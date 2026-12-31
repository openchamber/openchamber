import { type CommitItem } from '../../vendor/account-core/index.js';
import type { ItemBody, SyncAdapter, SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
import type { ItemState } from './state-store.js';
export declare const LIMITS: {
    itemPlaintextBytes: number;
    itemCiphertextBytes: number;
    inlineBytes: number;
    itemsPerCommit: number;
    inlineBytesPerCommit: number;
};
export type Outgoing = {
    key: string;
    item: ItemBody | null;
    hash: string | null;
    t: number;
};
export type PreparedItem = {
    key: string;
    hash: string | null;
    q: number;
    t: number;
    generation: number;
    commit: CommitItem;
    envelope: Uint8Array;
};
export type PrepareResult = {
    prepared: PreparedItem[];
    skipped: {
        key: string;
        reason: 'too-large';
    }[];
};
export declare const prepareOutgoing: (adapter: SyncAdapter, codec: ObjectCodec, transport: SyncTransport, deviceId: string, outgoing: Outgoing[], states: Record<string, ItemState>) => Promise<PrepareResult>;
export declare const batchCommits: (prepared: PreparedItem[]) => PreparedItem[][];
export declare const newCommitId: () => string;
export declare const deleteSetToken: (keys: string[]) => string;
export declare const tripsDeleteGuard: (deletes: number, liveObjects: number) => boolean;
