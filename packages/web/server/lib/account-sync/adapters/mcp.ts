import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { patchConfig } from '../../opencode/config-files.js';
import { deleteMcpEntry, readMcpEntries, writeMcpEntry } from '../../opencode/config-v2.js';
import type { ApplyResult, SyncAdapter } from '../contracts.js';
import { mcpDefinition, retainMcpCallback, type ConfigSyncStore } from './config-values.js';
import { adapterOptions, checkedChange, jsonObjectSchema, listedRecord, recordItem } from './records.js';
import { jsonItem, writeUserFile } from './support.js';

const nameSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/);
const serverSchema = jsonObjectSchema.refine((value) => value.type === 'local' || value.type === 'remote');

export const createMcpAdapter = (store: ConfigSyncStore): SyncAdapter & { machineBound(): string[] } => {
  const definitions = () => [...readMcpEntries(store.read())].map(([name, { value }]) => ({
    key: logicalKey(name), ...store.project(serverSchema.parse(value), ['mcp', name]),
  }));
  return {
    ...adapterOptions('mcp'),
    scopeOf: () => 'mcp',
    async list() {
      const servers = definitions();
      return {
        scopes: [{ id: 'mcp', complete: !servers.some(({ machineBound }) => machineBound) }],
        items: servers.filter(({ machineBound }) => !machineBound).map(({ key, value }) => listedRecord(key, 'mcp', value)),
      };
    },
    async read(key) {
      const entry = definitions().find((server) => server.key === key);
      if (!entry || entry.machineBound) throw new Error('MCP server is unavailable for sync');
      return recordItem(entry.value);
    },
    apply: async (ops) => ops.map((op): ApplyResult => {
      const parts = logicalKeyComponents(op.key);
      const name = nameSchema.safeParse(parts[0]);
      if (!name.success || parts.length !== 1) return { key: op.key, result: 'rejected', reason: 'Invalid MCP server name' };
      let used = new Set<string>();
      try {
        const result = patchConfig<ApplyResult>(store.file, (raw) => {
          const config = jsonObjectSchema.parse(raw);
          const existing = mcpDefinition(config, name.data);
          const previous = existing === undefined ? null : serverSchema.parse(existing);
          const current = previous && store.project(previous, ['mcp', name.data]);
          if (current?.machineBound) return { result: { key: op.key, result: 'deferred', reason: 'Local MCP server is machine-bound' } };
          const { result, next } = checkedChange(op, current?.value ?? null, serverSchema);
          if (next === undefined) return { result };
          const resolved = store.materialize(next ?? {}, ['mcp', name.data], config);
          if (resolved.missing) return { result: { key: op.key, result: 'deferred', reason: 'MCP server is waiting for its secrets' } };
          if (current && !store.allowsRemoval(current.secrets, resolved.used)) {
            return { result: { key: op.key, result: 'deferred', reason: 'A local MCP credential must be reconciled first' } };
          }
          if (next) {
            const portable = store.project(resolved.value, ['mcp', name.data]);
            if (portable.machineBound || !Buffer.from(jsonItem(portable.value).body).equals(jsonItem(next).body)) {
              return { result: { key: op.key, result: 'rejected', reason: 'MCP server contains unsupported values' } };
            }
            used = resolved.used;
            retainMcpCallback(resolved.value, previous);
            writeMcpEntry(config, name.data, resolved.value);
          } else deleteMcpEntry(config, name.data);
          return { result, patch: { mcp: config.mcp } };
        });
        if (result.result === 'applied') store.cleanup(used);
        return result;
      } catch {
        return { key: op.key, result: 'deferred', reason: 'MCP server could not be updated' };
      }
    }),
    watch: store.watch,
    machineBound: () => definitions().filter((server) => server.machineBound).map(({ key }) => key),
    async snapshot(dir) {
      const portable = definitions().filter((server) => !server.machineBound);
      await writeUserFile(path.join(dir, 'servers.json'), jsonItem(Object.fromEntries(portable.map(({ key, value }) => [key, value]))).body, false);
    },
  };
};
