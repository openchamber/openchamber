import { type Compression } from '../../vendor/account-core/index.js';
import type { FirstSyncChoice, ItemBody, KeyAccess, SyncAdapter, SyncPolicy, SyncTransport } from './contracts.js';
import { type SyncStatusSnapshot } from './status.js';
export type Checkpoint = 'scanned' | 'pulled' | 'apply-journaled' | 'applied' | 'pull-saved' | 'commit-journaled' | 'committed' | 'push-saved';
export declare const SECRET_NAMESPACES: Set<string>;
export type SyncEngineOptions = {
    dataDir: string;
    keys: KeyAccess;
    transport: SyncTransport;
    compression: Compression;
    adapters: SyncAdapter[];
    policy: () => SyncPolicy;
    kindEnabled: (namespace: string) => boolean;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    checkpoint?: ((point: Checkpoint, namespace: string) => Promise<void> | void) | undefined;
    onStatus?: ((status: SyncStatusSnapshot) => void) | undefined;
};
export type RoundMode = 'full' | 'pull-only';
export type SyncEngine = ReturnType<typeof createSyncEngine>;
export declare const createSyncEngine: (options: SyncEngineOptions) => {
    status: () => SyncStatusSnapshot;
    drain: () => Promise<void>;
    syncNamespace: (namespace: string, mode?: RoundMode) => Promise<void>;
    syncAll: (mode?: RoundMode) => Promise<void>;
    chooseFirstSync: (choice: FirstSyncChoice) => Promise<void>;
    readConflict: (namespace: string, key: string) => Promise<{
        base: ItemBody | null;
        local: ItemBody | null;
        remote: ItemBody | null;
        token: string;
    } | null>;
    resolveConflictWith: (namespace: string, key: string, token: string, write: (local: ItemBody | null) => Promise<boolean>) => Promise<"changed" | "gone" | "resolved">;
    resolveConflict: (namespace: string, key: string, token: string) => Promise<boolean>;
    setRetired: (namespace: string, retired: boolean) => Promise<boolean>;
    confirmDeletes: (namespace: string, token: string) => Promise<void>;
};
export declare class IncarnationChangedError extends Error {
    constructor();
}
