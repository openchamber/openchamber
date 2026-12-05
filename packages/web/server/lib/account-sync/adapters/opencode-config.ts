import fs from 'node:fs/promises';
import path from 'node:path';

import { mergeFields, type JsonObject } from '@openchamber/account-core';
import { patchConfig } from '../../opencode/config-files.js';
import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { configDocument, type ConfigSyncStore } from './config-values.js';
import { adapterOptions, checkedChange, jsonObjectSchema, listedRecord, recordItem } from './records.js';
import { jsonItem, parseJsonItem, writeUserFile } from './support.js';

const KEY = 'opencode.json';
const schema = jsonObjectSchema.refine((value) => !Object.hasOwn(value, 'mcp'));
const decode = (item: ItemBody | null) => item ? parseJsonItem(item, schema) : null;

export const createOpenCodeConfigAdapter = (store: ConfigSyncStore): SyncAdapter & { machineBound(): string[] } => {
  const project = (config: JsonObject) => store.project(configDocument(config), ['document']);
  const present = (value: JsonObject) => Object.keys(value).length > 0;
  return {
    ...adapterOptions('opencode-config'),
    scopeOf: () => KEY,
    async list() {
      const { value, machineBound } = project(store.read());
      return { scopes: [{ id: KEY, complete: !machineBound }], items: machineBound || !present(value) ? [] : [listedRecord(KEY, KEY, value)] };
    },
    async read(key) {
      const { value, machineBound } = project(store.read());
      if (key !== KEY || machineBound || !present(value)) throw new Error('OpenCode configuration is unavailable for sync');
      return recordItem(value);
    },
    apply: async (ops) => ops.map((op): ApplyResult => {
      if (op.key !== KEY) return { key: op.key, result: 'rejected', reason: 'Invalid configuration key' };
      let used = new Set<string>();
      try {
        const result = patchConfig<ApplyResult>(store.file, (raw) => {
          const current = jsonObjectSchema.parse(raw);
          const local = project(current);
          if (local.machineBound) return { result: { key: op.key, result: 'deferred', reason: 'Local OpenCode configuration is machine-bound' } };
          const { result, next } = checkedChange(op, present(local.value) ? local.value : null, schema);
          if (next === undefined) return { result };
          const resolved = store.materialize(next ?? {}, ['document'], current);
          if (resolved.missing) return { result: { key: op.key, result: 'deferred', reason: 'Configuration is waiting for its secrets' } };
          if (!store.allowsRemoval(local.secrets, resolved.used)) {
            return { result: { key: op.key, result: 'deferred', reason: 'A local configuration credential must be reconciled first' } };
          }
          const portable = project(resolved.value);
          if (portable.machineBound || (next && !Buffer.from(jsonItem(portable.value).body).equals(jsonItem(next).body))) {
            return { result: { key: op.key, result: 'rejected', reason: 'Configuration contains unsupported values' } };
          }
          const patch = Object.fromEntries(Object.keys(local.value).map((key) => [key, resolved.value[key]]));
          used = resolved.used;
          return { result, patch: { ...patch, ...resolved.value } };
        });
        if (result.result === 'applied') store.cleanup(used);
        return result;
      } catch {
        return { key: op.key, result: 'deferred', reason: 'OpenCode configuration could not be updated' };
      }
    }),
    merge({ base, local, remote }) {
      return { type: 'merged', item: jsonItem(mergeFields({
        base: decode(base),
        local: { ...local, value: decode(local.item) ?? {} },
        remote: { ...remote, value: decode(remote.item) ?? {} },
      }).merged) };
    },
    watch: store.watch,
    machineBound: () => project(store.read()).machineBound ? [KEY] : [],
    async snapshot(dir) {
      const { value, machineBound } = project(store.read());
      if (machineBound || !present(value)) return;
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await writeUserFile(path.join(dir, KEY), jsonItem(value).body, false);
    },
  };
};
