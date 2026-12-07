import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { logicalKey, logicalKeyComponents, type JsonObject, type JsonValue } from '@openchamber/account-core';
import { z } from 'zod';

import { patchConfig, readConfigFile, subscribeConfigChanges } from '../../opencode/config-files.js';
import { configFieldName, hasOpaqueCommandArguments, isAbsoluteConfigPath, isConfigSecretField, isConfigSecretMap } from '../../opencode/config-secret-fields.js';
import { readMcpEntries, writeMcpEntry } from '../../opencode/config-v2.js';
import { isRecord, isString } from '../../shared/guards.js';
import type { ApplyOp, ApplyResult, DirtyHint } from '../contracts.js';
import { configSecretStaging } from './config-staging.js';
import { checkedChange, jsonObjectSchema, watchFiles } from './records.js';
import { canonicalJsonText, revisionOf } from './support.js';

const secretValue = z.strictObject({ value: z.string() });
const oauthStateFields = new Set(['accesstoken', 'refreshtoken', 'idtoken', 'expiresat', 'token', 'tokens', 'verifier', 'codeverifier']);
const callbackFields = new Set(['redirecturi', 'callbackport']);
const endpointFields = new Set(['api', 'url', 'baseurl', 'endpoint', 'server', 'authorizationendpoint', 'tokenendpoint', 'authservermetadataurl']);
const configSubstitution = /\{(?:env|file):[^}]+\}/i;
const isCredentialField = (parts: string[]) => isConfigSecretField(parts.at(-1) ?? '', parts.at(-2) ?? '');
const isSafePart = (part: string) => part !== '__proto__' && part !== 'constructor' && part !== 'prototype';
const own = (value: JsonValue | undefined, key: string): JsonValue | undefined => {
  if ((!isRecord(value) && !Array.isArray(value)) || !Object.hasOwn(value, key)) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
};

const walk = (
  value: JsonValue, parts: string[], visit: (value: JsonValue, parts: string[]) => JsonValue | undefined,
): JsonValue | undefined => {
  const replacement = visit(value, parts);
  if (replacement !== value) return replacement;
  if (Array.isArray(value)) return value.map((child, index) => walk(child, [...parts, String(index)], visit) ?? null);
  if (!value || !isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    const next = walk(child, [...parts, key], visit);
    return next === undefined ? [] : [[key, next]];
  }));
};

export const configDocument = (config: JsonObject): JsonObject => {
  const { mcp: _mcp, ...rest } = config;
  return rest;
};
export const mcpDefinition = (config: JsonObject, name: string) => readMcpEntries(config).get(name)?.value;

export const retainMcpCallback = (definition: JsonObject, previous: JsonObject | null) => {
  const saved = previous?.oauth;
  const incoming = definition.oauth;
  if (!saved || !incoming || Array.isArray(saved) || Array.isArray(incoming) || !isRecord(saved) || !isRecord(incoming)) return;
  const local = Object.entries(saved).filter(([key]) => callbackFields.has(configFieldName(key)));
  definition.oauth = { ...incoming, ...Object.fromEntries(local) };
};

const portableValue = (value: string, home: string) => {
  if (!isAbsoluteConfigPath(value)) return value;
  if (!path.isAbsolute(value)) return undefined;
  const relative = path.relative(home, value);
  if (relative === '') return { $home: '.' };
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return undefined;
  return { $home: relative.split(path.sep).join('/') };
};

export const createConfigSyncStore = ({ file: jsonFile, dataDir, home, stagingKey, partition = 'local', canUseSecrets = () => true }: {
  file: string; dataDir: string; home: string; stagingKey: Uint8Array; partition?: string; canUseSecrets?: () => boolean;
}) => {
  const stageFile = path.join(dataDir, `opencode-config-secrets-${revisionOf(partition)}.enc`);
  const { read: stage, save: saveStage } = configSecretStaging(stageFile, stagingKey);
  const jsoncFile = `${jsonFile}c`;
  const configFile = () => {
    if (fs.lstatSync(jsonFile, { throwIfNoEntry: false }) || !fs.lstatSync(jsoncFile, { throwIfNoEntry: false })) return jsonFile;
    return jsoncFile;
  };
  const read = () => jsonObjectSchema.parse(readConfigFile(configFile()));
  const referenceOf = (document: JsonObject, parts: string[]) => {
    const [group, section, provider] = parts;
    const parent = group === 'mcp' || !section ? document
      : provider && (section === 'providers' || section === 'provider')
        ? own(own(document, section), provider) : own(document, section);
    const endpoints: JsonObject = {};
    if (parent !== undefined) walk(parent, [], (child, at) => {
      const field = configFieldName(at.at(-1) ?? '');
      if (isCredentialField(at)) return undefined;
      if (endpointFields.has(field) || (group === 'mcp' && (field === 'command' || field === 'cwd'))) {
        const key = JSON.stringify(at);
        endpoints[key] = walk(child, [], (part) => isString(part) ? portableValue(part, home) ?? part : part) ?? null;
        return undefined;
      }
      return child;
    });
    const authority = revisionOf(canonicalJsonText(endpoints));
    return logicalKey('config', ...parts.map((part) => part || '\0'), authority);
  };
  const project = (value: JsonObject, root: string[]) => {
    const secrets = new Map<string, string>();
    let machineBound = false;
    const result = walk(value, root, (child, parts) => {
      const field = configFieldName(parts.at(-1) ?? '');
      const parent = configFieldName(parts.at(-2) ?? '');
      if (parts[0] === 'mcp' && parts.length > 2 && !isConfigSecretMap(parent)
        && (oauthStateFields.has(field) || (parent === 'oauth' && callbackFields.has(field)))) return undefined;
      if ((field === 'command' && Array.isArray(child) && hasOpaqueCommandArguments(child)) || (field === 'tls' && isRecord(child))) machineBound = true;
      if (isCredentialField(parts)) {
        if (!isString(child)) {
          machineBound = true;
          return child;
        }
        const key = referenceOf(value, parts);
        secrets.set(key, child);
        return { $secret: key };
      }
      if (!isString(child)) return child;
      if (endpointFields.has(field) && configSubstitution.test(child)) machineBound = true;
      const fileSubstitution = /^\{file:(.+)\}$/.exec(child)?.[1];
      if (fileSubstitution && isAbsoluteConfigPath(fileSubstitution)) {
        const location = portableValue(fileSubstitution, home);
        if (location && !isString(location)) return { $file: location.$home };
        machineBound = true;
      }
      if (/^(https?|file):\/\//i.test(child)) {
        const url = URL.canParse(child) ? new URL(child) : null;
        if (!url || url.protocol === 'file:' || url.username || url.password
          || [...url.searchParams.keys()].some((key) => /token|secret|password|key|auth/i.test(key))) machineBound = true;
      }
      const portable = portableValue(child, home);
      if (portable === undefined) machineBound = true;
      return portable ?? child;
    });
    return { value: jsonObjectSchema.parse(result), machineBound, secrets };
  };
  const collect = (config: JsonObject) => {
    const list = [project(configDocument(config), ['document'])];
    for (const [name, { value }] of readMcpEntries(config)) {
      const parsed = jsonObjectSchema.safeParse(value);
      if (parsed.success) list.push(project(parsed.data, ['mcp', name]));
    }
    return {
      complete: list.every(({ machineBound }) => !machineBound),
      values: new Map(list.filter(({ machineBound }) => !machineBound).flatMap(({ secrets }) => [...secrets])),
    };
  };
  const materialize = (value: JsonObject, root: string[], current: JsonObject) => {
    let values: ReturnType<typeof collect>['values'] | undefined;
    let staged: ReturnType<typeof stage> | undefined;
    const used = new Set<string>();
    let missing = false;
    const decoded = walk(value, root, (child, parts) => {
      if (!parts.every(isSafePart)) throw new Error('Invalid synced configuration field');
      const ref = own(child, '$secret');
      if (ref !== undefined) {
        if (!isCredentialField(parts) || ref !== referenceOf(value, parts)) throw new Error('Invalid synced secret reference');
        if (!canUseSecrets()) {
          missing = true;
          return undefined;
        }
        values ??= collect(current).values;
        staged ??= stage();
        const saved = Object.hasOwn(staged, ref) ? staged[ref] : undefined;
        const resolved = values.get(ref) ?? (isString(saved) ? saved : undefined);
        if (resolved === undefined) missing = true;
        else used.add(ref);
        return resolved;
      }
      const homePath = own(child, '$home');
      const filePath = own(child, '$file');
      const relative = homePath ?? filePath;
      if (relative !== undefined) {
        if (!isString(relative) || isAbsoluteConfigPath(relative) || relative.split(/[\\/]/).includes('..')) {
          throw new Error('Invalid synced home path');
        }
        const resolved = path.resolve(home, relative);
        return homePath !== undefined ? resolved : `{file:${resolved}}`;
      }
      if (isString(child) && isCredentialField(parts)) throw new Error('Inline credential in synced configuration');
      return child;
    });
    return { value: jsonObjectSchema.parse(decoded), missing, used };
  };
  const deletionDigest = (key: string, value: string) => createHmac('sha256', stagingKey)
    .update(canonicalJsonText([key, value])).digest('base64url');
  const allowsRemoval = (values: Map<string, string>, retained: Set<string>) => {
    const removing = [...values].filter(([key]) => !retained.has(key));
    if (!removing.length) return true;
    if (!canUseSecrets()) return false;
    const staged = stage();
    return removing.every(([key, value]) => {
      const saved = Object.hasOwn(staged, key) ? staged[key] : undefined;
      return saved !== undefined && !isString(saved) && saved.deletion === deletionDigest(key, value);
    });
  };
  const cleanup = (used: Set<string>) => {
    const entries = stage();
    let changed = false;
    for (const key of used) {
      if (Object.hasOwn(entries, key) && isString(entries[key])) {
        delete entries[key];
        changed = true;
      }
    }
    if (changed) saveStage(entries);
  };
  const applySecret = (op: ApplyOp): ApplyResult => {
    const [, group, ...encoded] = logicalKeyComponents(op.key);
    const authority = encoded.pop();
    const parts = encoded.map((part) => part === '\0' ? '' : part);
    if (!authority || !/^[A-Za-z0-9_-]{43}$/.test(authority) || (group !== 'document' && group !== 'mcp') || !parts.every(isSafePart)
      || (group === 'mcp' ? parts.length < 2 : parts.length < 1)
      || !isCredentialField([group, ...parts]) || (group === 'document' && parts[0] === 'mcp')) {
      return { key: op.key, result: 'rejected', reason: 'Invalid configuration secret key' };
    }
    return patchConfig<ApplyResult>(configFile(), (raw) => {
      const config = jsonObjectSchema.parse(raw);
      const owner = group === 'document' ? configDocument(config) : mcpDefinition(config, parts[0] ?? '');
      const local = jsonObjectSchema.safeParse(owner);
      if (local.success && project(local.data, group === 'document' ? [group] : [group, parts[0] ?? '']).machineBound) {
        return { result: { key: op.key, result: 'deferred', reason: 'Local configuration is machine-bound' } };
      }
      const inline = collect(config).values.get(op.key);
      const staged = stage();
      const saved = Object.hasOwn(staged, op.key) ? staged[op.key] : undefined;
      const current = inline ?? (isString(saved) ? saved : undefined);
      const { result, next } = checkedChange(op, current === undefined ? null : { value: current }, secretValue);
      if (next === undefined) return { result };
      if (inline === undefined) {
        if (next) staged[op.key] = next.value;
        else delete staged[op.key];
        saveStage(staged);
        return { result };
      }
      if (!next) {
        const digest = deletionDigest(op.key, inline);
        if (!saved || isString(saved) || saved.deletion !== digest) {
          staged[op.key] = { deletion: digest };
          saveStage(staged);
        }
        return { result: { key: op.key, result: 'deferred', reason: 'Waiting for the configuration to remove this credential' } };
      }
      if (Object.hasOwn(staged, op.key)) {
        delete staged[op.key];
        saveStage(staged);
      }
      const [top] = parts;
      if (!top) return { result: { key: op.key, result: 'rejected', reason: 'Invalid configuration secret key' } };
      const replace = (value: JsonValue, root: string[]) => walk(value, root, (child, at) =>
        logicalKey(...at.map((part) => part || '\0')) === logicalKey(group, ...encoded) ? next.value : child);
      if (group === 'mcp') {
        const definition = jsonObjectSchema.parse(mcpDefinition(config, top));
        writeMcpEntry(config, top, replace(definition, [group, top]));
        return { patch: { mcp: config.mcp }, result };
      }
      const previous = config[top];
      if (previous === undefined) return { result: { key: op.key, result: 'changed' } };
      return { patch: { [top]: replace(previous, [group, top]) }, result };
    });
  };

  return {
    get file() { return configFile(); },
    read, project, materialize, allowsRemoval, cleanup, applySecret,
    listSecrets: () => {
      const { values, complete } = collect(read());
      const staged = stage();
      const entries = [...values];
      let changed = false;
      for (const [key, value] of Object.entries(staged)) {
        if (isString(value)) {
          if (!values.has(key)) {
            entries.push([key, value]);
            continue;
          }
        } else if (values.has(key)) {
          continue;
        }
        delete staged[key];
        changed = true;
      }
      if (changed) saveStage(staged);
      return { complete, entries };
    },
    watch(markDirty: (hint?: DirtyHint) => void) {
      const files = watchFiles([jsonFile, jsoncFile, stageFile], markDirty);
      const hook = subscribeConfigChanges((changed, user) => {
        if (changed === jsonFile || changed === jsoncFile) markDirty(user ? { origin: 'user' } : undefined);
      });
      return () => { files(); hook(); };
    },
  };
};

export type ConfigSyncStore = ReturnType<typeof createConfigSyncStore>;
