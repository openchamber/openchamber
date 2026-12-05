import path from 'node:path';

import { jsonObjectSchema, mergeFields } from '@openchamber/account-core';

import type { ItemBody, MergeInput, MergeResult, SyncAdapter } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';
import { jsonItem, parseJsonItem, revisionOf } from './support.js';

export const libraryDefaults = {
  schemaVersion: 1,
  upload: { mode: 'debounce', ms: 5000 },
  keepBase: 'body',
  compress: true,
  pad: false,
  available: () => ({ ok: true }),
  scopeOf: () => 'global',
} satisfies Pick<SyncAdapter, 'schemaVersion' | 'upload' | 'keepBase' | 'compress' | 'pad' | 'available' | 'scopeOf'>;

export const itemRevision = (item: ItemBody) => revisionOf(item.body);

export const globalListing = (items: Map<string, ItemBody>) => ({
  scopes: [{ id: 'global', complete: true }],
  items: Array.from(items, ([key, item]) => ({ key, scope: 'global', fingerprint: itemRevision(item) })),
});

export const readLibraryItem = (items: Map<string, ItemBody>, key: string) => {
  const item = items.get(key);
  if (!item) throw new Error(`${key} is missing`);
  return { item, revision: itemRevision(item) };
};

export const snapshotLibrary = async (dir: string, items: Map<string, ItemBody>) => {
  for (const [key, item] of items) {
    await writeFileDurable(path.join(dir, `${Buffer.from(key).toString('base64url')}.bin`), item.body);
  }
};

export const mergeLibraryFields = ({ base, local, remote }: MergeInput, {
  sets, parse = (item) => parseJsonItem(item, jsonObjectSchema),
}: { sets?: string[]; parse?: (item: ItemBody) => ReturnType<typeof jsonObjectSchema.parse> } = {}): MergeResult => {
  if (!local.item) return { type: 'take-remote' };
  if (!remote.item) return { type: 'take-local' };
  const sides: Parameters<typeof mergeFields>[0] = {
    base: base ? parse(base) : null,
    local: { value: parse(local.item), t: local.t, device: local.device },
    remote: { value: parse(remote.item), t: remote.t, device: remote.device },
  };
  if (sets) sides.sets = sets;
  const { merged } = mergeFields(sides);
  if (sets) for (const key of sets) {
    const values = merged[key];
    if (Array.isArray(values)) values.sort();
  }
  return { type: 'merged', item: jsonItem(merged) };
};
