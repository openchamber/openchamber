import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents, mergeFields, type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';

import { isGitIdentityId } from '../../project-identity/identity.js';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, Listing, MergeInput, MergeResult, SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
import { canonicalJsonText, jsonItem, parseJsonItem, revisionOf } from './support.js';

export const idleUpload = { mode: 'idle', maxWaitMs: 6 * 3600_000 } as const;
export const knowledgeDefaults = { schemaVersion: 1, keepBase: 'body', compress: true, pad: false, available: () => ({ ok: true } as const) } as const;
export const entryId = z.string().trim().min(1);
export const timestamp = z.number().nonnegative();

export const revision = (item: ItemBody) => revisionOf(`${item.contentType}:${canonicalJsonText(item.meta)}:${revisionOf(item.body)}`);
export const withRevision = (item: ItemBody) => ({ item, revision: revision(item) });
export const keyParts = (key: string) => {
  try {
    const parts = logicalKeyComponents(key);
    return logicalKey(...parts) === key ? parts : [];
  } catch {
    return [];
  }
};

export const mergeRecords = (input: MergeInput, valueOf: (item: ItemBody) => JsonObject) => {
  const { base, local, remote } = input;
  if (!local.item || !remote.item) return null;
  return mergeFields({
    base: base ? valueOf(base) : null,
    local: { value: valueOf(local.item), t: local.t, device: local.device },
    remote: { value: valueOf(remote.item), t: remote.t, device: remote.device },
  }).merged;
};

const recordSchema = z.record(z.string(), z.json());
export const mergeJsonFields = (input: MergeInput): MergeResult => {
  const value = mergeRecords(input, (item) => parseJsonItem(item, recordSchema));
  return value ? { type: 'merged', item: jsonItem(value) } : { type: 'take-remote' };
};

export const portableProject = (scope: string) => isGitIdentityId(scope);
export const projectsFor = (identity: AccountSyncServices['projectIdentityRuntime'], scope: string) =>
  identity.projectIdsWithIdentity(scope).sort();

export const listedScope = async <Entry>(
  listing: Listing, scope: string, load: () => Promise<Entry[] | null>,
  describe: (entry: Entry) => { id: string; fingerprint: string; machineBound?: boolean } | null,
) => {
  try {
    const entries = await load();
    const items = [];
    for (const entry of (entries ?? []).map(describe)) {
      if (!entry?.id || entry.id !== entry.id.normalize('NFC')) continue;
      const key = logicalKey(...scope.split('/'), entry.id);
      if (entry.machineBound || scope.startsWith('path_') || scope.startsWith('project/path_')) {
        (listing.skipped ??= []).push({ key, title: entry.id, reason: 'machine-bound' });
      } else {
        items.push({ scope, key, fingerprint: entry.fingerprint });
      }
    }
    listing.items.push(...items);
    listing.scopes.push({ id: scope, complete: entries !== null && entries.length === items.length });
  } catch {
    listing.scopes.push({ id: scope, complete: false });
  }
};

export const applyEntries = async (ops: ApplyOp[], apply: (op: ApplyOp) => Promise<ApplyResult>) => {
  const results: ApplyResult[] = [];
  for (const op of ops) {
    try {
      results.push(await apply(op));
    } catch {
      results.push({ key: op.key, result: 'deferred', reason: 'Personal storage could not be read or written' });
    }
  }
  return results;
};

export const entryResult = (op: ApplyOp, result: 'applied' | 'changed' | 'invalid' | 'missing-dependency' | 'unavailable'): ApplyResult => {
  if (result === 'applied') return { key: op.key, result, revision: op.type === 'put' ? revision(op.item) : null };
  if (result === 'changed') return { key: op.key, result };
  if (result === 'invalid') return { key: op.key, result: 'rejected', reason: 'Item cannot be stored without changing its definition' };
  return { key: op.key, result: 'deferred', reason: result === 'missing-dependency' ? 'A linked plan or todo must sync first' : 'Personal storage is unavailable for this project' };
};

export const watchTogether = (markDirty: (hint?: DirtyHint) => void, ...watches: SyncAdapter['watch'][]) => {
  const stops = watches.map((watch) => watch(markDirty));
  return () => { for (const stop of stops) stop(); };
};

export const snapshotItems = async (adapter: Pick<SyncAdapter, 'list' | 'read'>, dir: string) => {
  for (const { key } of (await adapter.list()).items) {
    const { item } = await adapter.read(key);
    const file = path.join(dir, `${revisionOf(key)}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const backup = { key, contentType: item.contentType, meta: item.meta, body: Buffer.from(item.body).toString('base64') };
    await fs.writeFile(file, JSON.stringify(backup), { mode: 0o600 });
  }
};
