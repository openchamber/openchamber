import type { folderChangesBodySchema } from './folder-changes.js';
import type { z } from 'zod';
export interface SessionFolder {
    id: string;
    name: string;
    sessionIds: string[];
    createdAt: number;
    parentId?: string | null | undefined;
    sessionSources?: Record<string, string> | undefined;
    mergedFolderIds?: string[] | undefined;
}
export type SessionFoldersMap = Record<string, SessionFolder[]>;
export type FolderTombstones = Record<string, number>;
export interface MachineSessions {
    machine: {
        name: string;
        serverId: string | null;
    };
    sessions: Record<string, {
        title: string;
        pin: {
            at: number;
            list: string | null;
        } | null;
    }>;
}
export type MachineSessionsMap = Record<string, Record<string, MachineSessions>>;
export type MemberTombstones = Record<string, FolderTombstones>;
export type FolderChange = z.infer<typeof folderChangesBodySchema>['changes'][number];
export interface StoredFolderSnapshot {
    version: 1;
    foldersMap: SessionFoldersMap;
    collapsedFolderIds: string[];
    deletedFolderIds?: FolderTombstones | undefined;
    folderOrder?: Record<string, string[]> | undefined;
    machineSessions?: MachineSessionsMap | undefined;
    removedMemberIds?: MemberTombstones | undefined;
    updatedAt?: unknown;
}
export interface FolderSnapshot extends StoredFolderSnapshot {
    updatedAt: number;
}
export type FolderChangesResult = {
    snapshot: StoredFolderSnapshot;
    changed: false;
} | {
    snapshot: FolderSnapshot;
    changed: true;
};
type SessionFoldersResponse = (StoredFolderSnapshot & {
    exists: boolean;
}) | {
    version: 1;
    exists: false;
} | {
    error: string;
} | {
    success: true;
};
type RouteResponse = import('../shared/http-contracts.js').Response<SessionFoldersResponse>;
type RouteHandler = (req: {
    body: unknown;
}, res: RouteResponse) => Promise<RouteResponse>;
export interface SessionFoldersApp {
    get: (path: string, handler: RouteHandler) => void;
    post: (path: string, handler: RouteHandler) => void;
    patch: (path: string, handler: RouteHandler) => void;
}
export interface SessionFoldersDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'readFile' | 'writeFile' | 'rename' | 'unlink'>;
    path: Pick<typeof import('node:path'), 'join' | 'dirname'>;
    openchamberDataDir: string;
    onChanged?: ((updatedAt: number) => void) | undefined;
    onRedirectsChanged?: ((updatedAt: number) => void) | undefined;
    now?: (() => number) | undefined;
}
export {};
