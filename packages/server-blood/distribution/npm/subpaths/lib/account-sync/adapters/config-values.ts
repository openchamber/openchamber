import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { logicalKey, logicalKeyComponents, type JsonObject, type JsonValue } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { patchConfig, readConfigFile, subscribeConfigChanges } from '../../opencode/config-files.js';
import { configFieldName, hasOpaqueCommandArguments, isAbsoluteConfigPath, isConfigSecretField, isConfigSecretMap } from '../../opencode/config-secret-fields.js';
import { readMcpEntries, writeMcpEntry } from '../../opencode/config-v2.js';
import { isRecord, isString } from '../../shared/guards.js';
import { configSecretStaging } from './config-staging.js';
import { checkedChange, jsonObjectSchema, watchFiles } from './records.js';
import { canonicalJsonText, revisionOf } from './support.js';
import type { ApplyResult } from '../../../../contracts/lib/account-sync/contracts.js';
import type * as Config from '../../../../contracts/lib/account-sync/adapters/config-values.js';

type Visit = (value: JsonValue, parts: string[]) => JsonValue | undefined;
type Stage = ReturnType<typeof configSecretStaging>;
const walk = binding<(value: JsonValue, root: string[], visit: Visit) => JsonValue | undefined>('account.configWalk');
const safe = binding<(parts: string[]) => boolean>('account.configSafe');
const classify = binding<(field: string, parent: string, mcp: boolean, secretMap: boolean) => 'omit' | 'endpoint' | 'value'>('account.configField');
const pending = binding<(staged: ReturnType<Stage['read']>, live: Map<string, string>, check: typeof isString,
  save: Stage['save']) => [string, string][]>('account.configStage');
const credential = (parts: string[]) => isConfigSecretField(parts.at(-1) ?? '', parts.at(-2) ?? '');
const encode = (part: string) => part || '\0';
const secretSchema = z.strictObject({ value: z.string() });
function own(source: JsonValue | undefined, field: string): JsonValue | undefined {
  if (!isRecord(source) && !Array.isArray(source)) return undefined;
  return Object.getOwnPropertyDescriptor(source, field)?.value;
}
export const configDocument: typeof Config.configDocument = ({ mcp: _mcp, ...document }) => document;
export const mcpDefinition: typeof Config.mcpDefinition = (config, name) => readMcpEntries(config).get(name)?.value;
export const retainMcpCallback: typeof Config.retainMcpCallback = (definition, previous) => {
  const saved = previous?.oauth;
  if (!isRecord(saved) || !isRecord(definition.oauth) || Array.isArray(saved) || Array.isArray(definition.oauth)) return;
  const local = Object.entries(saved).filter(([field]) => ['redirecturi', 'callbackport'].includes(configFieldName(field)));
  definition.oauth = { ...definition.oauth, ...Object.fromEntries(local) };
};
function portable(home: string, value: string) {
  if (!isAbsoluteConfigPath(value)) return value;
  if (!path.isAbsolute(value)) return undefined;
  const relative = path.relative(home, value);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return undefined;
  return { $home: relative.split(path.sep).join('/') || '.' };
}
function boundUrl(text: string) {
  if (!/^(https?|file):\/\//i.test(text)) return false;
  if (!URL.canParse(text)) return true;
  const url = new URL(text);
  return url.protocol === 'file:' || Boolean(url.username || url.password) ||
    [...url.searchParams.keys()].some(key => /token|secret|password|key|auth/i.test(key));
}
export const createConfigSyncStore: typeof Config.createConfigSyncStore = ({
  file, dataDir, home, stagingKey, partition = 'local', canUseSecrets = () => true,
}) => {
  const sidecar = path.join(dataDir, `opencode-config-secrets-${revisionOf(partition)}.enc`);
  const stage = configSecretStaging(sidecar, stagingKey);
  const jsonc = `${file}c`;
  const exists = (name: string) => fs.lstatSync(name, { throwIfNoEntry: false });
  const filename = () => exists(file) || !exists(jsonc) ? file : jsonc;
  const read = () => jsonObjectSchema.parse(readConfigFile(filename()));
  function reference(document: JsonObject, parts: string[]) {
    const [group, section, provider] = parts;
    let parent: JsonValue | undefined = document;
    if (group !== 'mcp' && section) {
      parent = own(document, section);
      if (provider && (section === 'providers' || section === 'provider')) parent = own(parent, provider);
    }
    const endpoints: JsonObject = {};
    if (parent !== undefined) walk(parent, [], (child, at) => {
      if (credential(at)) return undefined;
      const field = configFieldName(at.at(-1) ?? '');
      if (classify(field, '', false, false) !== 'endpoint' && !(group === 'mcp' && (field === 'command' || field === 'cwd'))) return child;
      endpoints[JSON.stringify(at)] = walk(child, [], value => isString(value) ? portable(home, value) ?? value : value) ?? null;
      return undefined;
    });
    return logicalKey('config', ...parts.map(encode), revisionOf(canonicalJsonText(endpoints)));
  }
  function project(document: JsonObject, root: string[]) {
    const secrets = new Map<string, string>();
    let machineBound = false;
    const result = walk(document, root, (child, parts) => {
      const field = configFieldName(parts.at(-1) ?? '');
      const parent = configFieldName(parts.at(-2) ?? '');
      const kind = classify(field, parent, parts[0] === 'mcp' && parts.length > 2, isConfigSecretMap(parent));
      if (kind === 'omit') return undefined;
      if ((field === 'command' && Array.isArray(child) && hasOpaqueCommandArguments(child)) ||
        (field === 'tls' && isRecord(child))) machineBound = true;
      if (credential(parts)) {
        if (!isString(child)) { machineBound = true; return child; }
        const key = reference(document, parts);
        secrets.set(key, child);
        return { $secret: key };
      }
      if (!isString(child)) return child;
      if ((kind === 'endpoint' && /\{(?:env|file):[^}]+\}/i.test(child)) || boundUrl(child)) machineBound = true;
      const filePath = /^\{file:(.+)\}$/.exec(child)?.[1];
      if (filePath && isAbsoluteConfigPath(filePath)) {
        const mapped = portable(home, filePath);
        if (mapped && !isString(mapped)) return { $file: mapped.$home };
        machineBound = true;
      }
      const mapped = portable(home, child);
      if (mapped === undefined) machineBound = true;
      return mapped ?? child;
    });
    return { value: jsonObjectSchema.parse(result), machineBound, secrets };
  }
  function collect(config: JsonObject) {
    const sections = [project(configDocument(config), ['document'])];
    for (const [name, entry] of readMcpEntries(config)) {
      const data = jsonObjectSchema.safeParse(entry.value);
      if (data.success) sections.push(project(data.data, ['mcp', name]));
    }
    return {
      complete: sections.every(item => !item.machineBound),
      values: new Map(sections.flatMap(item => item.machineBound ? [] : [...item.secrets])),
    };
  }
  const digest = (key: string, value: string) =>
    createHmac('sha256', stagingKey).update(canonicalJsonText([key, value])).digest('base64url');
  return {
    get file() { return filename(); },
    read, project,
    materialize(document, root, current) {
      let live: Map<string, string> | undefined;
      let staged: ReturnType<Stage['read']> | undefined;
      const used = new Set<string>();
      let missing = false;
      const result = walk(document, root, (child, parts) => {
        if (!safe(parts)) throw new Error('Invalid synced configuration field');
        const ref = own(child, '$secret');
        if (ref !== undefined) {
          if (!credential(parts) || ref !== reference(document, parts)) throw new Error('Invalid synced secret reference');
          if (!canUseSecrets()) { missing = true; return undefined; }
          live ??= collect(current).values;
          staged ??= stage.read();
          const saved = Object.hasOwn(staged, ref) ? staged[ref] : undefined;
          const value = live.get(ref) ?? (isString(saved) ? saved : undefined);
          if (value === undefined) missing = true;
          else used.add(ref);
          return value;
        }
        const homePath = own(child, '$home');
        const relative = homePath ?? own(child, '$file');
        if (relative !== undefined) {
          if (!isString(relative) || isAbsoluteConfigPath(relative) || relative.split(/[\\/]/).includes('..')) {
            throw new Error('Invalid synced home path');
          }
          const resolved = path.resolve(home, relative);
          return homePath !== undefined ? resolved : `{file:${resolved}}`;
        }
        if (isString(child) && credential(parts)) throw new Error('Inline credential in synced configuration');
        return child;
      });
      return { value: jsonObjectSchema.parse(result), missing, used };
    },
    allowsRemoval(values, retained) {
      const removed = [...values].filter(([key]) => !retained.has(key));
      if (!removed.length) return true;
      if (!canUseSecrets()) return false;
      const entries = stage.read();
      return removed.every(([key, value]) => {
        const saved = Object.hasOwn(entries, key) ? entries[key] : undefined;
        return saved !== undefined && !isString(saved) && saved.deletion === digest(key, value);
      });
    },
    cleanup(used) {
      const entries = stage.read();
      let changed = false;
      for (const key of used) {
        if (Object.hasOwn(entries, key) && isString(entries[key])) { delete entries[key]; changed = true; }
      }
      if (changed) stage.save(entries);
    },
    applySecret(op) {
      const [, group, ...encoded] = logicalKeyComponents(op.key);
      const authority = encoded.pop();
      const parts = encoded.map(part => part === '\0' ? '' : part);
      const [top] = parts;
      const invalid = (): ApplyResult => ({ key: op.key, result: 'rejected', reason: 'Invalid configuration secret key' });
      if (!authority || !/^[A-Za-z0-9_-]{43}$/.test(authority) || (group !== 'document' && group !== 'mcp') ||
        !safe(parts) || parts.length < (group === 'mcp' ? 2 : 1) || !credential([group, ...parts]) ||
        (group === 'document' && top === 'mcp')) return invalid();
      return patchConfig<ApplyResult>(filename(), raw => {
        const config = jsonObjectSchema.parse(raw);
        const local = jsonObjectSchema.safeParse(group === 'document' ? configDocument(config) : mcpDefinition(config, top ?? ''));
        if (local.success && project(local.data, group === 'document' ? [group] : [group, top ?? '']).machineBound) {
          return { result: { key: op.key, result: 'deferred', reason: 'Local configuration is machine-bound' } };
        }
        const inline = collect(config).values.get(op.key);
        const entries = stage.read();
        const saved = Object.hasOwn(entries, op.key) ? entries[op.key] : undefined;
        const value = inline ?? (isString(saved) ? saved : undefined);
        const { next, result } = checkedChange(op, value === undefined ? null : { value }, secretSchema);
        if (next === undefined) return { result };
        if (inline === undefined) {
          if (next) entries[op.key] = next.value;
          else delete entries[op.key];
          stage.save(entries);
          return { result };
        }
        if (!next) {
          const deletion = digest(op.key, inline);
          if (!saved || isString(saved) || saved.deletion !== deletion) {
            entries[op.key] = { deletion };
            stage.save(entries);
          }
          return { result: { key: op.key, result: 'deferred', reason: 'Waiting for the configuration to remove this credential' } };
        }
        if (Object.hasOwn(entries, op.key)) { delete entries[op.key]; stage.save(entries); }
        if (!top) return { result: invalid() };
        const target = logicalKey(group, ...encoded);
        const replace = (value: JsonValue) => walk(value, [group, top], (node, at) => logicalKey(...at.map(encode)) === target ? next.value : node);
        if (group === 'mcp') {
          writeMcpEntry(config, top, replace(jsonObjectSchema.parse(mcpDefinition(config, top))));
          return { result, patch: { mcp: config.mcp } };
        }
        const previous = config[top];
        if (previous === undefined) return { result: { key: op.key, result: 'changed' } };
        return { result, patch: { [top]: replace(previous) } };
      });
    },
    listSecrets() {
      const { values, complete } = collect(read());
      return { complete, entries: [...values, ...pending(stage.read(), values, isString, stage.save)] };
    },
    watch(markDirty) {
      const stop = watchFiles([file, jsonc, sidecar], markDirty);
      const unsubscribe = subscribeConfigChanges((changed, user) => {
        if (changed === file || changed === jsonc) markDirty(user ? { origin: 'user' } : undefined);
      });
      return () => { stop(); unsubscribe(); };
    },
  };
};
