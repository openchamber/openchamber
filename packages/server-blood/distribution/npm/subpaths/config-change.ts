import { z } from 'zod';
import { logicalKeyComponents } from '@openchamber/account-core';
import { binding } from './native.js';
import { patchConfig } from './lib/opencode/config-files.js';
import { deleteMcpEntry, writeMcpEntry } from './lib/opencode/config-v2.js';
import { configDocument, mcpDefinition, retainMcpCallback } from './lib/account-sync/adapters/config-values.js';
import { checkedChange, jsonObjectSchema } from './lib/account-sync/adapters/records.js';
import { jsonItem } from './lib/account-sync/adapters/support.js';
import type { ConfigSyncStore } from '../contracts/lib/account-sync/adapters/config-values.js';
import type { ApplyOp, ApplyResult } from '../contracts/lib/account-sync/contracts.js';

type Value = z.infer<typeof jsonObjectSchema>;
type Projected = ReturnType<ConfigSyncStore['project']>;
const change = binding<(op: ApplyOp, mcp: boolean, local: Projected | null,
  check: () => { result: ApplyResult; next?: Value | null },
  resolve: (next: Value | null) => ReturnType<ConfigSyncStore['materialize']>, allowed: ConfigSyncStore['allowsRemoval'],
  verify: (value: Value, next: Value | null) => boolean, write: (value: Value, used: Set<string>, next: Value | null) => void
) => ApplyResult>('account.configChange');
export const documentSchema = jsonObjectSchema.refine(value => !Object.hasOwn(value, 'mcp'));
export const serverSchema = jsonObjectSchema.refine(value => value.type === 'local' || value.type === 'remote');
const name = z.string().regex(/^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/);
export function configChange(store: ConfigSyncStore, op: ApplyOp, mcp: boolean): ApplyResult {
  const { key } = op;
  const parts = mcp ? logicalKeyComponents(key) : [key];
  const id = parts[0] ?? '';
  if (mcp && (parts.length !== 1 || !name.safeParse(id).success)) return { key, result: 'rejected', reason: 'Invalid MCP server name' };
  if (!mcp && key !== 'opencode.json') return { key, result: 'rejected', reason: 'Invalid configuration key' };
  const root = mcp ? ['mcp', id] : ['document'];
  let retained = new Set<string>();
  try {
    const result = patchConfig<ApplyResult>(store.file, raw => {
      const config = jsonObjectSchema.parse(raw);
      const original = mcp ? mcpDefinition(config, id) : configDocument(config);
      const previous = original === undefined ? null : mcp ? serverSchema.parse(original) : jsonObjectSchema.parse(original);
      const local = previous && store.project(previous, root);
      let patch: Record<string, z.JSONType | undefined> | undefined;
      const result = change(op, mcp, local,
        () => checkedChange(op, local && (mcp || Object.keys(local.value).length) ? local.value : null, mcp ? serverSchema : documentSchema),
        next => store.materialize(next ?? {}, root, config), store.allowsRemoval,
        (value, next) => {
          const projected = store.project(mcp ? value : configDocument(value), root);
          return !projected.machineBound && (!next || Buffer.from(jsonItem(projected.value).body).equals(jsonItem(next).body));
        },
        (value, used, next) => {
          if (mcp) {
            if (next) {
              retained = used;
              retainMcpCallback(value, previous);
              writeMcpEntry(config, id, value);
            } else deleteMcpEntry(config, id);
            patch = { mcp: config.mcp };
          } else {
            retained = used;
            patch = { ...Object.fromEntries(Object.keys(local?.value ?? {}).map(field => [field, value[field]])), ...value };
          }
        });
      return patch ? { result, patch } : { result };
    });
    if (result.result === 'applied') store.cleanup(retained);
    return result;
  } catch {
    return { key, result: 'deferred', reason: mcp ? 'MCP server could not be updated' : 'OpenCode configuration could not be updated' };
  }
}
