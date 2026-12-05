import type { FirstSyncChoice, ItemBody, MergeResult, SyncAdapter } from './contracts.js';
import type { RemoteObject } from './remote.js';
import type { ItemState } from './state-store.js';

export type LocalView = {
  key: string;
  scope: string;
  hash: string | null;
  t: number;
};

export type Decision =
  | { type: 'none' }
  | { type: 'record' }
  | { type: 'apply'; item: ItemBody | null; then: 'synced' | 'dirty' }
  | { type: 'upload' }
  | { type: 'conflict'; reason: string }
  | { type: 'hold'; status: 'needs-update'; reason: string };

export type ReconcileInput = {
  adapter: SyncAdapter;
  state: ItemState | undefined;
  local: LocalView | null;
  remote: RemoteObject | null;
  remoteHash: string | null;
  firstSyncChoice: FirstSyncChoice | null;
  deviceId: string;
  readBase: () => Promise<ItemBody | null>;
  readLocal: () => Promise<ItemBody | null>;
};

const laterSide = (localT: number, localDevice: string, remoteT: number, remoteDevice: string): 'local' | 'remote' => {
  if (localT !== remoteT) return localT > remoteT ? 'local' : 'remote';
  return localDevice >= remoteDevice ? 'local' : 'remote';
};

const fromMerge = (result: MergeResult, remote: RemoteObject): Decision => {
  if (result.type === 'take-local') return { type: 'upload' };
  if (result.type === 'take-remote') return { type: 'apply', item: remote.item, then: 'synced' };
  if (result.type === 'merged') return { type: 'apply', item: result.item, then: 'dirty' };
  return { type: 'conflict', reason: `${result.regions.length} conflicting region(s)` };
};

export const reconcileItem = async (input: ReconcileInput): Promise<Decision> => {
  const { adapter, state, local, remote, remoteHash } = input;
  const baseHash = state?.baseHash ?? null;
  const localHash = local ? local.hash : state?.localHash ?? null;
  const localChanged = localHash !== baseHash;

  if (remote && remote.schemaVersion > adapter.schemaVersion) {
    return { type: 'hold', status: 'needs-update', reason: `Written by a newer OpenChamber (schema ${remote.schemaVersion})` };
  }
  if (remote?.retirement) {
    if (localHash !== null) return { type: 'upload' };
    return { type: 'record' };
  }
  if (!remote) {
    if (!localChanged) return { type: 'none' };
    if (state?.status === 'needs-update') return { type: 'none' };
    if (state?.status === 'conflict') return { type: 'none' };
    return { type: 'upload' };
  }
  if (localHash === remoteHash) return { type: 'record' };
  if (!localChanged) return { type: 'apply', item: remote.item, then: 'synced' };

  if (remote.item === null) return { type: 'upload' };
  if (baseHash === null && input.firstSyncChoice) {
    return input.firstSyncChoice === 'account' ? { type: 'apply', item: remote.item, then: 'synced' } : { type: 'upload' };
  }
  if (localHash === null) return { type: 'apply', item: remote.item, then: 'synced' };

  const localItem = await input.readLocal();
  if (!localItem) return { type: 'apply', item: remote.item, then: 'synced' };
  if (adapter.merge) {
    return fromMerge(adapter.merge({
      key: remote.key,
      base: await input.readBase(),
      local: { item: localItem, t: local?.t ?? 0, device: input.deviceId },
      remote: { item: remote.item, t: remote.record.t, device: remote.record.device },
    }), remote);
  }
  return laterSide(local?.t ?? 0, input.deviceId, remote.record.t, remote.record.device) === 'local'
    ? { type: 'upload' }
    : { type: 'apply', item: remote.item, then: 'synced' };
};
