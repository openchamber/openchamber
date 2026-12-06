import { createHash } from 'node:crypto';

import { AccountCoreError, fromBase64Url, isReservedKey, RESERVED_KEYS, toBase64Url, type CommitItem } from '@openchamber/account-core';

import type { SyncAdapter, SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
import { RETIREMENT_META } from './remote.js';
import { batchCommits, LIMITS, newCommitId, type PreparedItem } from './push.js';

const encoder = new TextEncoder();

export const writeRetired = async ({ adapter, codec, transport, deviceId, incarnation, generation, retired, now }: {
  adapter: SyncAdapter;
  codec: ObjectCodec;
  transport: SyncTransport;
  deviceId: string;
  incarnation: string;
  generation: () => number;
  retired: boolean;
  now: () => number;
}): Promise<number> => {
  const namespace = adapter.namespace;
  const overview = await transport.overview();
  const version = overview.namespaces.find((entry) => entry.namespace === namespace)?.version ?? 0;
  const live: { key: string; q: number }[] = [];
  let stateQ = 0;
  let after: string | null = null;
  do {
    const page = await transport.snapshot(namespace, version, after);
    for (const row of page.items) {
      const envelope = row.body !== undefined ? fromBase64Url(row.body) : await transport.downloadBlob(row.blobId ?? '');
      let opened;
      try {
        opened = await codec.open(namespace, row.oid, envelope);
      } catch (error) {
        if (error instanceof AccountCoreError) continue;
        throw error;
      }
      if (opened.derivedOid !== row.oid) continue;
      if (opened.header.k === RESERVED_KEYS.state) stateQ = Math.max(stateQ, opened.header.q);
      else if (!isReservedKey(opened.header.k) && !adapter.replicas?.matches(opened.header.k) && retired && !opened.header.del) live.push({ key: opened.header.k, q: opened.header.q });
    }
    after = page.nextAfter;
  } while (after);

  const seal = async (key: string, q: number, body: Uint8Array | null): Promise<PreparedItem> => {
    const t = now();
    const sealed = await codec.seal(namespace, {
      header: { k: key, s: adapter.schemaVersion, q, t, d: deviceId, del: body === null, ct: body ? 'application/json' : 'application/octet-stream', m: body === null ? { [RETIREMENT_META]: true } : {} },
      body: body ?? new Uint8Array(0),
      compress: false,
      pad: false,
    });
    const base = { oid: sealed.oid, deleted: body === null, size: sealed.envelope.length, digest: sealed.digest };
    let commit: CommitItem;
    if (sealed.envelope.length > LIMITS.inlineBytes) {
      const { blobId } = await transport.uploadBlob(namespace, sealed.envelope, createHash('sha256').update(sealed.envelope).digest('base64url'));
      commit = { ...base, blobId };
    } else {
      commit = { ...base, body: toBase64Url(sealed.envelope) };
    }
    return { key, hash: null, q, t, generation: sealed.generation, commit, envelope: sealed.envelope };
  };

  const marker = await seal(RESERVED_KEYS.state, stateQ + 1, encoder.encode(JSON.stringify({ retired })));
  const prepared: PreparedItem[] = [];
  for (const object of live) prepared.push(await seal(object.key, object.q + 1, null));
  const single = batchCommits([...prepared, marker]);
  const batches = single.length === 1 ? single : [[marker], ...batchCommits(prepared)];
  let baseVersion = version;
  for (const batch of batches) {
    ({ version: baseVersion } = await transport.commit(namespace, {
      baseVersion, incarnation, generation: generation(), commitId: newCommitId(), items: batch.map((entry) => entry.commit),
    }));
  }
  return baseVersion;
};
