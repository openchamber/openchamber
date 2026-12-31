import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents, mergeFields } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { isGitIdentityId } from '../../project-identity/identity.js';
import { canonicalJsonText, jsonItem, parseJsonItem, revisionOf } from './support.js';
import type * as Knowledge from '../../../../contracts/lib/account-sync/adapters/knowledge-support.js';
import type { Listing } from '../../../../contracts/lib/account-sync/contracts.js';

export const idleUpload = { mode: 'idle', maxWaitMs: 21600000 } as const;
export const knowledgeDefaults = { schemaVersion: 1, keepBase: 'body', compress: true, pad: false, available: () => ({ ok: true } as const) } as const;
export const entryId = z.string().trim().min(1);
export const timestamp = z.number().nonnegative();
export const revision: typeof Knowledge.revision = item =>
  revisionOf(`${item.contentType}:${canonicalJsonText(item.meta)}:${revisionOf(item.body)}`);
export const withRevision: typeof Knowledge.withRevision = item => ({ item, revision: revision(item) });
export const keyParts: typeof Knowledge.keyParts = key => {
  try {
    const parts = logicalKeyComponents(key);
    return logicalKey(...parts) === key ? parts : [];
  } catch { return []; }
};
export const mergeRecords: typeof Knowledge.mergeRecords = ({ base, local, remote }, parse) => {
  if (!local.item || !remote.item) return null;
  return mergeFields({
    base: base ? parse(base) : null,
    local: { value: parse(local.item), t: local.t, device: local.device },
    remote: { value: parse(remote.item), t: remote.t, device: remote.device },
  }).merged;
};
const schema = z.record(z.string(), z.json());
export const mergeJsonFields: typeof Knowledge.mergeJsonFields = input => {
  const merged = mergeRecords(input, item => parseJsonItem(item, schema));
  return merged ? { type: 'merged', item: jsonItem(merged) } : { type: 'take-remote' };
};
export const portableProject = (scope: string) => isGitIdentityId(scope);
export const projectsFor: typeof Knowledge.projectsFor = (identity, scope) => identity.projectIdsWithIdentity(scope).sort();
const keyOf = (scope: string, id: string) => logicalKey(...scope.split('/'), id);
const classify = binding<(listing: Listing, scope: string, entry: ReturnType<Parameters<typeof Knowledge.listedScope>[3]>,
  key: typeof keyOf) => Listing['items'][number] | undefined>('account.knowledgeEntry');
export const listedScope: typeof Knowledge.listedScope = async (listing, scope, load, describe) => {
  try {
    const values = await load();
    const items = (values ?? []).map(describe).flatMap(entry => classify(listing, scope, entry, keyOf) ?? []);
    listing.items.push(...items);
    listing.scopes.push({ id: scope, complete: values?.length === items.length });
  } catch { listing.scopes.push({ id: scope, complete: false }); }
};
export const applyEntries: typeof Knowledge.applyEntries = async (ops, apply) => {
  const results: Awaited<ReturnType<typeof Knowledge.applyEntries>> = [];
  for (const op of ops) {
    try { results.push(await apply(op)); } catch {
      results.push({ key: op.key, result: 'deferred', reason: 'Personal storage could not be read or written' });
    }
  }
  return results;
};
const result = binding<(...args: [...Parameters<typeof Knowledge.entryResult>, typeof revision]) =>
  ReturnType<typeof Knowledge.entryResult>>('account.knowledgeResult');
export const entryResult: typeof Knowledge.entryResult = (op, status) => result(op, status, revision);
export const watchTogether: typeof Knowledge.watchTogether = (notify, ...watchers) => {
  const unsubscribe = watchers.map(watch => watch(notify));
  return () => { for (const stop of unsubscribe) stop(); };
};
export const snapshotItems: typeof Knowledge.snapshotItems = async (adapter, dir) => {
  for (const { key } of (await adapter.list()).items) {
    const { item: { contentType, meta, body } } = await adapter.read(key);
    const file = path.join(dir, `${revisionOf(key)}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, JSON.stringify({ key, contentType, meta, body: Buffer.from(body).toString('base64') }), { mode: 0o600 });
  }
};
