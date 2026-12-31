import path from 'node:path';
import { jsonObjectSchema, mergeFields } from '@openchamber/account-core';
import { writeFileDurable } from '../state-store.js';
import { jsonItem, parseJsonItem, revisionOf } from './support.js';
import type * as Library from '../../../../contracts/lib/account-sync/adapters/library-store.js';
import type { ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';

export const libraryDefaults: typeof Library.libraryDefaults = {
  schemaVersion: 1, upload: { mode: 'debounce', ms: 5000 }, keepBase: 'body', compress: true, pad: false,
  available: () => ({ ok: true }), scopeOf: () => 'global',
};
export const itemRevision: typeof Library.itemRevision = item => revisionOf(item.body);
export const globalListing: typeof Library.globalListing = items => ({
  scopes: [{ id: 'global', complete: true }],
  items: Array.from(items, ([key, item]) => ({ key, scope: 'global', fingerprint: itemRevision(item) })),
});
export const readLibraryItem: typeof Library.readLibraryItem = (items, key) => {
  const item = items.get(key);
  if (!item) throw new Error(`${key} is missing`);
  return { item, revision: itemRevision(item) };
};
export const snapshotLibrary: typeof Library.snapshotLibrary = async (dir, items) => {
  for (const [key, item] of items) {
    const name = Buffer.from(key).toString('base64url');
    await writeFileDurable(path.join(dir, `${name}.bin`), item.body);
  }
};
export const mergeLibraryFields: typeof Library.mergeLibraryFields = ({ base, local, remote }, {
  sets, parse = (item: ItemBody) => parseJsonItem(item, jsonObjectSchema),
} = {}) => {
  if (!local.item) return { type: 'take-remote' };
  if (!remote.item) return { type: 'take-local' };
  const { merged } = mergeFields({
    base: base ? parse(base) : null,
    local: { value: parse(local.item), t: local.t, device: local.device },
    remote: { value: parse(remote.item), t: remote.t, device: remote.device },
    ...(sets && { sets }),
  });
  for (const field of sets ?? []) {
    const values = merged[field];
    if (Array.isArray(values)) values.sort();
  }
  return { type: 'merged', item: jsonItem(merged) };
};
