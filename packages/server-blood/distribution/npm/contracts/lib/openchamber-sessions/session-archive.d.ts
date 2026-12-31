import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { Application, Response } from '../shared/http-contracts.js';
import type { createArchiveStore } from './archive-store.js';
import type { SessionClient } from './opencode-client-contract.js';
export interface ArchiveReadOptions {
    signal?: AbortSignal | undefined;
}
export interface OpenCodeSessionArchive {
    setArchived: (sessionID: string, archived: boolean) => Promise<void>;
    readArchivedAt: (sessionID: string, options?: ArchiveReadOptions) => Promise<number | null | undefined>;
    remove: (sessionID: string, directory: string | undefined) => Promise<'removed' | 'missing'>;
    stopShells: (sessionID: string) => void;
}
export declare const createOpenCodeSessionArchive: ({ clientFor }: {
    clientFor: (directory?: string) => SessionClient;
}) => OpenCodeSessionArchive;
interface SessionArchiveOptions {
    store: ReturnType<typeof createArchiveStore>;
    openCode: OpenCodeSessionArchive;
    announce?: (sessionID: string, archivedAt: number | null) => void;
}
export declare const createSessionArchive: ({ store, openCode, announce }: SessionArchiveOptions) => {
    archive: (ids: string[], stamp: number) => Promise<{
        archived: {
            id: string;
            archivedAt: number;
        }[];
        failedIds: string[];
    }>;
    unarchive: (ids: string[]) => Promise<{
        restored: {
            id: string;
            archivedAt: null;
        }[];
        failedIds: string[];
    }>;
    unarchiveIf: (id: string, mayRestore: () => Promise<boolean>) => Promise<"failed" | "refused" | "restored">;
    archivedAt: (sessionID: string) => Promise<number | null>;
    deleteIfArchivedBefore: (id: string, cutoff: number, directory: string | undefined) => Promise<"deleted" | "kept" | "missing">;
    runForSession: <Result>(key: string, task: () => Promise<Result>) => Promise<Result>;
    isArchived: (sessionID: string) => Promise<boolean>;
    archiveState: (sessionID: string, { signal }?: ArchiveReadOptions) => Promise<"active" | "archived" | "unknown">;
    migrateLegacy: () => Promise<number>;
};
type DeleteIfArchivedBefore = (sessionID: string, cutoff: number, directory: string | undefined) => Promise<'deleted' | 'kept' | 'missing'>;
export declare function registerArchivedSessionDeleteRoute(app: Application, deleteIfArchivedBefore: DeleteIfArchivedBefore, sendError: (res: Response, error: OpenChamberControlError, fallback: string) => Response): void;
export {};
