export type NamespaceSyncState = 'disabled' | 'blocked-by-policy' | 'retired' | 'needs-choice' | 'idle' | 'dirty' | 'syncing' | 'conflict' | 'needs-confirmation' | 'needs-update' | 'error';
export type NamespaceStatus = {
    state: NamespaceSyncState;
    lastSyncedAt: number | null;
    pending: number;
    conflicts: {
        key: string;
        title: string;
    }[];
    deferred: {
        key: string;
        title: string;
        reason: string;
    }[];
    skipped: {
        key: string;
        title: string;
        reason: 'too-large' | 'quota' | 'machine-bound';
    }[];
    rejected: {
        oid: string;
        reason: string;
    }[];
    pendingDeletes: {
        token: string;
        keys: string[];
    } | null;
    error: {
        code: string;
        message: string;
        at: number;
    } | null;
};
export type SyncStatusSnapshot = {
    state: 'idle' | 'syncing' | 'error' | 'paused';
    lastSyncedAt: number | null;
    namespaces: Record<string, NamespaceStatus>;
};
export declare const createStatusBoard: (namespaces: string[], now: () => number, onStatus?: (status: SyncStatusSnapshot) => void) => {
    set(namespace: string, update: Partial<NamespaceStatus>): void;
    snapshot: () => SyncStatusSnapshot;
    namespacesIn: (state: NamespaceSyncState) => string[];
};
