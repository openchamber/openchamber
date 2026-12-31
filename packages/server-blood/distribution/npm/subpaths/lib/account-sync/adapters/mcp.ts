import path from 'node:path';
import { logicalKey } from '@openchamber/account-core';
import { configChange, serverSchema } from '../../../config-change.js';
import { readMcpEntries } from '../../opencode/config-v2.js';
import { adapterOptions, listedRecord, recordItem } from './records.js';
import { jsonItem, writeUserFile } from './support.js';
import type { createMcpAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/mcp.js';

export const createMcpAdapter: typeof Create = store => {
  const definitions = () => Array.from(readMcpEntries(store.read()), ([name, entry]) => ({
    key: logicalKey(name), ...store.project(serverSchema.parse(entry.value), ['mcp', name]),
  }));
  return {
    ...adapterOptions('mcp'), scopeOf: () => 'mcp',
    async list() {
      const entries = definitions();
      return {
        scopes: [{ id: 'mcp', complete: entries.every(item => !item.machineBound) }],
        items: entries.flatMap(item => item.machineBound ? [] : [listedRecord(item.key, 'mcp', item.value)]),
      };
    },
    async read(key) {
      const entry = definitions().find(item => item.key === key);
      if (!entry || entry.machineBound) throw new Error('MCP server is unavailable for sync');
      return recordItem(entry.value);
    },
    apply: async ops => ops.map(op => configChange(store, op, true)),
    watch: store.watch,
    machineBound: () => definitions().filter(item => item.machineBound).map(item => item.key),
    async snapshot(dir) {
      const entries = definitions().filter(item => !item.machineBound);
      const body = jsonItem(Object.fromEntries(entries.map(item => [item.key, item.value]))).body;
      await writeUserFile(path.join(dir, 'servers.json'), body, false);
    },
  };
};
