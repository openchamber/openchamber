import type { ConflictRegion, JsonObject, SyncOverview, PullPage, SnapshotPage, CommitRequest, SyncErrorCode } from '../../vendor/account-core/index.js';
export type ItemBody = {
    body: Uint8Array;
    contentType: string;
    meta: JsonObject;
};
export type LocalItem = {
    key: string;
    scope: string;
    fingerprint: string;
};
export type ScopeListing = {
    id: string;
    complete: boolean;
};
export type Listing = {
    scopes: ScopeListing[];
    items: LocalItem[];
    incompleteKeys?: string[];
    deletedKeys?: string[];
    skipped?: {
        key: string;
        title: string;
        reason: 'machine-bound';
    }[];
};
export type ApplyOp = {
    type: 'put';
    key: string;
    scope: string;
    item: ItemBody;
    expectedRevision: string | null;
} | {
    type: 'delete';
    key: string;
    scope: string;
    expectedRevision: string;
};
export type ApplyResult = {
    key: string;
    result: 'applied';
    revision: string | null;
} | {
    key: string;
    result: 'changed';
} | {
    key: string;
    result: 'deferred' | 'rejected';
    reason: string;
};
export type Side = {
    item: ItemBody | null;
    t: number;
    device: string;
};
export type MergeInput = {
    key: string;
    base: ItemBody | null;
    local: Side;
    remote: Side;
};
export type MergeResult = {
    type: 'merged';
    item: ItemBody;
} | {
    type: 'take-local';
} | {
    type: 'take-remote';
} | {
    type: 'conflict';
    regions: ConflictRegion[];
};
export type UploadMode = {
    mode: 'debounce';
    ms: number;
} | {
    mode: 'idle';
    maxWaitMs: number;
};
export type Availability = {
    ok: true;
} | {
    ok: false;
    reason: 'policy' | 'disabled' | 'not-ready';
};
export type DirtyHint = {
    origin: 'user' | 'agent';
};
export interface SyncAdapter {
    namespace: string;
    schemaVersion: number;
    upload: UploadMode;
    keepBase: 'body' | 'hash';
    compress: boolean;
    pad: boolean;
    lazy?(key: string): boolean;
    replicas?: {
        matches(key: string): boolean;
        read(key: string): Promise<{
            item: ItemBody;
            revision: string;
        } | null>;
    };
    recordedDeletes?: {
        matches(key: string): boolean;
        forget(keys: string[]): Promise<void>;
    };
    available(): Availability;
    list(): Promise<Listing>;
    read(key: string): Promise<{
        item: ItemBody;
        revision: string;
    }>;
    apply(ops: ApplyOp[]): Promise<ApplyResult[]>;
    merge?(input: MergeInput): MergeResult;
    watch(markDirty: (hint?: DirtyHint) => void): () => void;
    snapshot?(dir: string): Promise<void>;
    scopeOf(key: string): string;
    titleOf?(key: string): string;
    isFirstSyncDefault?(item: ItemBody): boolean;
    writeResolution?(key: string, text: string, expected: string): Promise<boolean>;
}
export interface KeyAccess {
    readonly deviceId: string;
    readonly keyspace: string;
    readonly incarnation: string;
    currentGeneration(): number;
    dataKey(namespace: string, generation: number): Promise<CryptoKey>;
    objectIdKey(namespace: string): Promise<CryptoKey>;
    refresh(): Promise<void>;
}
export type SyncTransportErrorCode = SyncErrorCode | 'offline' | 'server_error' | 'unauthorized' | 'bad_response';
export declare class SyncTransportError extends Error {
    readonly code: SyncTransportErrorCode;
    readonly status: number;
    readonly retryAfterMs: number | null;
    readonly currentVersion: number | null;
    constructor(code: SyncTransportErrorCode, status: number, message: string, details?: {
        retryAfterMs?: number | null;
        currentVersion?: number | null;
    });
}
export interface SyncTransport {
    overview(): Promise<SyncOverview>;
    pull(namespace: string, since: number): Promise<PullPage>;
    snapshot(namespace: string, at: number, after: string | null): Promise<SnapshotPage>;
    commit(namespace: string, request: CommitRequest): Promise<{
        version: number;
    }>;
    uploadBlob(namespace: string, bytes: Uint8Array, sha256: string): Promise<{
        blobId: string;
    }>;
    downloadBlob(blobId: string): Promise<Uint8Array>;
}
export type SyncPolicy = {
    accountSync: boolean;
    accountSyncSecrets: boolean;
};
export type FirstSyncChoice = 'account' | 'local';
