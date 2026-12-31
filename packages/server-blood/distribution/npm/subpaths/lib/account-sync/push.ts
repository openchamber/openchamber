import { createHash, randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import { upload } from '../../account-outgoing.js';
import { highestSeen } from './remote.js';
import type * as Push from '../../../contracts/lib/account-sync/push.js';

export const LIMITS = {
  itemPlaintextBytes: 5000000, itemCiphertextBytes: 6291456, inlineBytes: 16384,
  itemsPerCommit: 500, inlineBytesPerCommit: 4194304,
};
const batch = binding<(items: Push.PreparedItem[], limits: typeof LIMITS) => Push.PreparedItem[][]>('account.batchCommits');
export const batchCommits: typeof Push.batchCommits = items => batch(items, LIMITS);
export const tripsDeleteGuard = binding<typeof Push.tripsDeleteGuard>('account.deleteGuard');
export const newCommitId = () => randomBytes(18).toString('base64url');
export const deleteSetToken = (keys: string[]) => createHash('sha256').update([...keys].sort().join('\0')).digest('base64url');
export const prepareOutgoing: typeof Push.prepareOutgoing = async (adapter, codec, transport, deviceId, entries, states) => {
  const result: Push.PrepareResult = { prepared: [], skipped: [] };
  for (const { key, item, hash, t } of entries) {
    if (item && item.body.length > LIMITS.itemPlaintextBytes) {
      result.skipped.push({ key, reason: 'too-large' });
      continue;
    }
    const state = states[key];
    const q = 1 + (state ? highestSeen(state)?.q ?? 0 : 0);
    const sealed = await codec.seal(adapter.namespace, {
      header: { k: key, s: adapter.schemaVersion, q, t, d: deviceId, del: item === null,
        ct: item?.contentType ?? 'application/octet-stream', m: item?.meta ?? {} },
      body: item?.body ?? new Uint8Array(), compress: adapter.compress, pad: adapter.pad,
    });
    if (sealed.envelope.length > LIMITS.itemCiphertextBytes) {
      result.skipped.push({ key, reason: 'too-large' });
      continue;
    }
    const commit = await upload(adapter.namespace, transport, sealed, item === null, LIMITS.inlineBytes);
    result.prepared.push({ key, hash, q, t, generation: sealed.generation, commit, envelope: sealed.envelope });
  }
  return result;
};
