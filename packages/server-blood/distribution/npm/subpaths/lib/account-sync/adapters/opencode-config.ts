import fs from 'node:fs/promises';
import path from 'node:path';
import { mergeFields } from '@openchamber/account-core';
import { configChange, documentSchema } from '../../../config-change.js';
import { configDocument } from './config-values.js';
import { adapterOptions, listedRecord, recordItem } from './records.js';
import { jsonItem, parseJsonItem, writeUserFile } from './support.js';
import type { createOpenCodeConfigAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/opencode-config.js';
import type { ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';

const file = 'opencode.json';
const decode = (item: ItemBody | null) => item && parseJsonItem(item, documentSchema);
export const createOpenCodeConfigAdapter: typeof Create = store => {
  const project = () => store.project(configDocument(store.read()), ['document']);
  return {
    ...adapterOptions('opencode-config'), scopeOf: () => file,
    async list() {
      const { value, machineBound } = project();
      return { scopes: [{ id: file, complete: !machineBound }], items: !machineBound && Object.keys(value).length ? [listedRecord(file, file, value)] : [] };
    },
    async read(key) {
      const { value, machineBound } = project();
      if (key !== file || machineBound || !Object.keys(value).length) throw new Error('OpenCode configuration is unavailable for sync');
      return recordItem(value);
    },
    apply: async ops => ops.map(op => configChange(store, op, false)),
    merge({ base, local, remote }) {
      const { merged } = mergeFields({ base: decode(base), local: { ...local, value: decode(local.item) ?? {} },
        remote: { ...remote, value: decode(remote.item) ?? {} } });
      return { type: 'merged', item: jsonItem(merged) };
    },
    watch: store.watch,
    machineBound: () => project().machineBound ? [file] : [],
    async snapshot(dir) {
      const { value, machineBound } = project();
      if (machineBound || !Object.keys(value).length) return;
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await writeUserFile(path.join(dir, file), jsonItem(value).body, false);
    },
  };
};
