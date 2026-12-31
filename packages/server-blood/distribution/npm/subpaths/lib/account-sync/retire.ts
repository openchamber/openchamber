import { AccountCoreError, fromBase64Url, isReservedKey, RESERVED_KEYS, type ObjectHeader } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { upload } from '../../account-outgoing.js';
import { batchCommits, LIMITS, newCommitId } from './push.js';
import { RETIREMENT_META } from './remote.js';
import type { writeRetired as Write } from '../../../contracts/lib/account-sync/retire.js';
import type { PreparedItem } from '../../../contracts/lib/account-sync/push.js';
import type { SyncAdapter } from '../../../contracts/lib/account-sync/contracts.js';

const classify = binding<(header: ObjectHeader, state: string, reserved: typeof isReservedKey, adapter: SyncAdapter, retired: boolean) =>
  'state' | 'live' | undefined>('account.retireCandidate');
export const writeRetired: typeof Write = async ({ adapter, codec, transport, deviceId, incarnation, generation, retired, now }) => {
  const { namespace, schemaVersion } = adapter;
  const overview = await transport.overview();
  let version = overview.namespaces.find(entry => entry.namespace === namespace)?.version ?? 0;
  const live: ObjectHeader[] = [];
  let sequence = 0;
  let after: string | null = null;
  do {
    const page = await transport.snapshot(namespace, version, after);
    for (const row of page.items) {
      const envelope = row.body === undefined ? await transport.downloadBlob(row.blobId ?? '') : fromBase64Url(row.body);
      let opened;
      try { opened = await codec.open(namespace, row.oid, envelope); }
      catch (error) {
        if (error instanceof AccountCoreError) continue;
        throw error;
      }
      if (opened.derivedOid !== row.oid) continue;
      const { header } = opened;
      const kind = classify(header, RESERVED_KEYS.state, isReservedKey, adapter, retired);
      if (kind === 'state') sequence = Math.max(sequence, header.q);
      if (kind === 'live') live.push(header);
    }
    after = page.nextAfter;
  } while (after);
  async function seal(key: string, q: number, body: Uint8Array | null): Promise<PreparedItem> {
    const t = now();
    const sealed = await codec.seal(namespace, {
      body: body ?? new Uint8Array(), compress: false, pad: false,
      header: { k: key, s: schemaVersion, q, t, d: deviceId, del: !body,
        ct: body ? 'application/json' : 'application/octet-stream', m: body ? {} : { [RETIREMENT_META]: true } },
    });
    const commit = await upload(namespace, transport, sealed, !body, LIMITS.inlineBytes);
    return { key, hash: null, q, t, generation: sealed.generation, commit, envelope: sealed.envelope };
  }
  const marker = await seal(RESERVED_KEYS.state, sequence + 1, new TextEncoder().encode(JSON.stringify({ retired })));
  const deleted: PreparedItem[] = [];
  for (const header of live) deleted.push(await seal(header.k, header.q + 1, null));
  const all = batchCommits([...deleted, marker]);
  for (const batch of all.length === 1 ? all : [[marker], ...batchCommits(deleted)]) {
    const response = await transport.commit(namespace, {
      baseVersion: version, incarnation, generation: generation(), commitId: newCommitId(), items: batch.map(entry => entry.commit),
    });
    version = response.version;
  }
  return version;
};
