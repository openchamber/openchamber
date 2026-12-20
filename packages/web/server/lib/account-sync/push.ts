import { createHash, randomBytes } from 'node:crypto';

import { toBase64Url, type CommitItem } from '@openchamber/account-core';

import type { ItemBody, SyncAdapter, SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
import { highestSeen } from './remote.js';
import type { ItemState } from './state-store.js';

export const LIMITS = {
  itemPlaintextBytes: 5 * 1000 * 1000,
  itemCiphertextBytes: 6 * 1024 * 1024,
  inlineBytes: 16 * 1024,
  itemsPerCommit: 500,
  inlineBytesPerCommit: 4 * 1024 * 1024,
};

export type Outgoing = { key: string; item: ItemBody | null; hash: string | null; t: number };

export type PreparedItem = {
  key: string;
  hash: string | null;
  q: number;
  t: number;
  generation: number;
  commit: CommitItem;
  envelope: Uint8Array;
};

export type PrepareResult = { prepared: PreparedItem[]; skipped: { key: string; reason: 'too-large' }[] };

export const prepareOutgoing = async (
  adapter: SyncAdapter,
  codec: ObjectCodec,
  transport: SyncTransport,
  deviceId: string,
  outgoing: Outgoing[],
  states: Record<string, ItemState>,
): Promise<PrepareResult> => {
  const result: PrepareResult = { prepared: [], skipped: [] };
  for (const entry of outgoing) {
    if (entry.item && entry.item.body.length > LIMITS.itemPlaintextBytes) {
      result.skipped.push({ key: entry.key, reason: 'too-large' });
      continue;
    }
    const state = states[entry.key];
    const q = (state ? highestSeen(state)?.q ?? 0 : 0) + 1;
    const sealed = await codec.seal(adapter.namespace, {
      header: {
        k: entry.key, s: adapter.schemaVersion, q, t: entry.t, d: deviceId, del: entry.item === null,
        ct: entry.item?.contentType ?? 'application/octet-stream', m: entry.item?.meta ?? {},
      },
      body: entry.item?.body ?? new Uint8Array(0),
      compress: adapter.compress,
      pad: adapter.pad,
    });
    if (sealed.envelope.length > LIMITS.itemCiphertextBytes) {
      result.skipped.push({ key: entry.key, reason: 'too-large' });
      continue;
    }
    const base = { oid: sealed.oid, deleted: entry.item === null, size: sealed.envelope.length, digest: sealed.digest };
    let commit: CommitItem;
    if (sealed.envelope.length > LIMITS.inlineBytes) {
      const sha256 = createHash('sha256').update(sealed.envelope).digest('base64url');
      const { blobId } = await transport.uploadBlob(adapter.namespace, sealed.envelope, sha256);
      commit = { ...base, blobId };
    } else {
      commit = { ...base, body: toBase64Url(sealed.envelope) };
    }
    result.prepared.push({ key: entry.key, hash: entry.hash, q, t: entry.t, generation: sealed.generation, commit, envelope: sealed.envelope });
  }
  return result;
};

export const batchCommits = (prepared: PreparedItem[]): PreparedItem[][] => {
  const batches: PreparedItem[][] = [];
  let inline = 0;
  for (const item of prepared) {
    const size = item.commit.body?.length ?? 0;
    const last = batches.at(-1);
    if (!last || last.length >= LIMITS.itemsPerCommit || inline + size > LIMITS.inlineBytesPerCommit) {
      batches.push([item]);
      inline = size;
    } else {
      last.push(item);
      inline += size;
    }
  }
  return batches;
};

export const newCommitId = (): string => randomBytes(18).toString('base64url');

export const deleteSetToken = (keys: string[]): string =>
  createHash('sha256').update([...keys].sort().join('\u0000')).digest('base64url');

export const tripsDeleteGuard = (deletes: number, liveObjects: number): boolean =>
  (deletes > 10 && deletes > liveObjects * 0.3) || deletes > 100;
