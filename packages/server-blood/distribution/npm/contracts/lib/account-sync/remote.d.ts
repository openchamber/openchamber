import { type JsonObject, type RejectReason } from '../../vendor/account-core/index.js';
import { type ItemBody, type SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
import type { NamespaceState, RemoteRecord } from './state-store.js';
export type RemoteObject = {
    key: string;
    oid: string;
    envelope: Uint8Array;
    item: ItemBody | null;
    record: RemoteRecord;
    schemaVersion: number;
    fromPending: boolean;
    retirement: boolean;
};
export type PullOutcome = {
    objects: Map<string, RemoteObject>;
    cursor: number;
    rejected: {
        oid: string;
        reason: RejectReason | 'bad-ciphertext';
    }[];
    snapshotOids: Set<string> | null;
    retired: boolean | null;
};
export declare const highestSeen: (item: {
    remote: RemoteRecord | null;
    pendingRemote: RemoteRecord | null;
}) => RemoteRecord | null;
export declare const pullRemote: (transport: SyncTransport, codec: ObjectCodec, namespace: string, state: NamespaceState, currentGeneration: () => number, replay?: (key: string) => boolean) => Promise<PullOutcome>;
export declare const RETIREMENT_META = "retired";
export declare const isRetirement: (header: {
    del: boolean;
    m: JsonObject;
}) => boolean;
