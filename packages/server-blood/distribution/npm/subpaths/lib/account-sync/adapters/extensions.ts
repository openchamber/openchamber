import path from 'node:path';
import { jsonEqual, mergeFields } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import { extensionsPersistPath, onExtensionStorePublished } from '../../guests/persist.js';
import { extensionSourceId } from '../../guests/sync-source.js';
import { extensionSyncItemSchema, importSyncedExtension, readPortableExtensions, validExtensionSyncItem } from '../../guests/sync-store.js';
import { writeFileDurable } from '../state-store.js';
import { itemRevision, libraryDefaults } from './library-store.js';
import { fileStamp, jsonItem, parseJsonItem } from './support.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createExtensionsAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/extensions.js';

type Value = z.infer<typeof extensionSyncItemSchema>;
const fields = z.record(z.string(), z.json());
const sourceKey = /^(?:git|zip)_[a-f0-9]{64}$/;
function encode(value: Value) {
  const item = jsonItem(fields.parse(value));
  return { item, revision: itemRevision(item) };
}
function canonical(item: ItemBody) {
  try {
    const value = parseJsonItem(item, extensionSyncItemSchema);
    return Buffer.from(item.body).equals(encode(value).item.body) ? value : null;
  } catch { return null; }
}
const change = binding<(op: ApplyOp, pattern: RegExp, decode: typeof canonical, valid: typeof validExtensionSyncItem) =>
  ApplyResult | { value: Value | null }>('account.extensionChange');
export const createExtensionsAdapter: typeof Create = ({ dataDir, gitBinary, openchamberVersion }) => {
  const persistPath = extensionsPersistPath(dataDir);
  const read = () => readPortableExtensions(persistPath, gitBinary?.());
  return {
    namespace: 'extensions', ...libraryDefaults,
    async list() {
      const items = (await read()).map(value => ({ key: extensionSourceId(value.source), scope: 'global', fingerprint: encode(value).revision }));
      return { scopes: [{ id: 'global', complete: true }], items };
    },
    async read(key) {
      const value = (await read()).find(entry => extensionSourceId(entry.source) === key);
      if (!value) throw new Error('Extension source disappeared');
      return encode(value);
    },
    async apply(ops) {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const selection = change(op, sourceKey, canonical, validExtensionSyncItem);
        if ('result' in selection) { results.push(selection); continue; }
        const { value } = selection;
        const revision = value && encode(value).revision;
        const result = await importSyncedExtension({ persistPath, gitBinary: gitBinary?.(), openchamberVersion }, op.key, value,
          current => (current && encode(current).revision) === op.expectedRevision);
        results.push(result.result === 'applied' ? { key: op.key, result: 'applied', revision } : { key: op.key, ...result });
      }
      return results;
    },
    merge({ base, local, remote }) {
      if (!local.item || !remote.item) return { type: 'take-remote' };
      const left = parseJsonItem(local.item, fields);
      const right = parseJsonItem(remote.item, fields);
      const { merged } = mergeFields({ base: base ? parseJsonItem(base, fields) : null,
        local: { ...local, value: left }, remote: { ...remote, value: right } });
      if (jsonEqual(merged, left)) return { type: 'take-local' };
      return jsonEqual(merged, right) ? { type: 'take-remote' } : { type: 'merged', item: jsonItem(merged) };
    },
    watch(mark) {
      const off = onExtensionStorePublished((file, origin) => {
        if (file === persistPath) mark(origin ? { origin } : undefined);
      });
      const watcher = createFolderChangeWatch({ root: dataDir, pollMs: 1000, fingerprint: () => fileStamp(persistPath), onChange: () => mark() });
      return () => { off(); watcher.stop(); };
    },
    async snapshot(dir) {
      for (const value of await read()) await writeFileDurable(path.join(dir, `${extensionSourceId(value.source)}.json`), encode(value).item.body);
    },
  };
};
