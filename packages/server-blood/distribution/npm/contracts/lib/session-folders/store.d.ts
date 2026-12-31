import type { FolderChange, FolderSnapshot, FolderTombstones, MachineSessionsMap, MemberTombstones, SessionFoldersDependencies, SessionFoldersMap, StoredFolderSnapshot } from './contracts.js';
export declare const MAX_SESSION_FOLDERS_BODY_BYTES: number;
export declare class SessionFoldersError extends Error {
    status: number;
    constructor(message: string, status: number);
}
export declare const isObjectRecord: (value: unknown) => value is object;
export declare const isPositiveRevision: (value: unknown) => value is number;
export declare const isStoredFolderSnapshot: (snapshot: unknown) => snapshot is StoredFolderSnapshot;
export declare const createSessionFoldersStore: (dependencies: SessionFoldersDependencies) => {
    now: () => number;
    readSnapshot: () => Promise<(StoredFolderSnapshot & {
        exists: true;
    }) | {
        version: 1;
        exists: false;
    }>;
    readCurrent: () => Promise<StoredFolderSnapshot>;
    applyChanges: (changes: FolderChange[]) => Promise<{
        snapshot: StoredFolderSnapshot;
        changed: boolean;
        exists: boolean;
    }>;
    mutate: <T>(plan: (current: StoredFolderSnapshot, timestamp: number) => {
        changes: FolderChange[];
        value: T;
    }) => Promise<{
        snapshot: {
            version: 1;
            foldersMap: SessionFoldersMap;
            collapsedFolderIds: string[];
            deletedFolderIds?: FolderTombstones | undefined;
            folderOrder?: Record<string, string[]> | undefined;
            removedMemberIds?: MemberTombstones | undefined;
            updatedAt?: unknown;
        };
        changed: boolean;
        value: T;
    }>;
    mergeWholeCopy: (body: StoredFolderSnapshot) => Promise<{
        snapshot: FolderSnapshot;
        changed: boolean;
    }>;
    importSnapshot: <T>(plan: (current: StoredFolderSnapshot, timestamp: number) => {
        snapshot: StoredFolderSnapshot;
        value: T;
        afterCommit?: (() => void) | undefined;
    } | Promise<{
        snapshot: StoredFolderSnapshot;
        value: T;
        afterCommit?: (() => void) | undefined;
    }>) => Promise<T>;
    readTargetResolver: () => Promise<(directory: string, projectDirectory: string, target: string) => string>;
    openMachineSessionsCache(account: string): {
        read: () => MachineSessionsMap;
        replace(reports: MachineSessionsMap): void;
        close(): void;
    };
    retainScopes(check: (scope: string) => Promise<boolean>): () => void;
    subscribe(listener: (origin?: 'user') => void): () => void;
};
export type SessionFoldersStore = ReturnType<typeof createSessionFoldersStore>;
