import type { FirstSyncChoice, ItemBody, SyncAdapter } from './contracts.js';
import type { RemoteObject } from './remote.js';
import type { ItemState } from './state-store.js';
export type LocalView = {
    key: string;
    scope: string;
    hash: string | null;
    t: number;
};
export type Decision = {
    type: 'none';
} | {
    type: 'record';
} | {
    type: 'apply';
    item: ItemBody | null;
    then: 'synced' | 'dirty';
} | {
    type: 'upload';
} | {
    type: 'conflict';
    reason: string;
} | {
    type: 'hold';
    status: 'needs-update';
    reason: string;
};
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
export declare const reconcileItem: (input: ReconcileInput) => Promise<Decision>;
