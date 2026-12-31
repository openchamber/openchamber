import { z } from 'zod';
import { type SubmoduleRecord } from './worktree-archive-submodules.js';
export declare const WORKTREE_ARCHIVE_REF_PREFIX = "refs/openchamber/archive/";
export declare const assertWorktreeArchiveId: <Id>(id: Id) => string;
export declare const sessionIdListSchema: z.ZodPipe<z.ZodCatch<z.ZodArray<z.ZodUnknown>>, z.ZodTransform<string[], unknown[]>>;
declare const worktreeArchiveRecordSchema: z.ZodObject<{
    path: z.ZodString;
    branch: z.ZodCatch<z.ZodString>;
    title: z.ZodCatch<z.ZodString>;
    archivedAt: z.ZodCatch<z.ZodNumber>;
    sessionIds: z.ZodPipe<z.ZodCatch<z.ZodArray<z.ZodUnknown>>, z.ZodTransform<string[], unknown[]>>;
}, z.core.$strip>;
type WorktreeArchiveRecord = z.infer<typeof worktreeArchiveRecordSchema>;
export declare const parseWorktreeArchiveMessage: (message: string) => {
    path: string;
    branch: string;
    title: string;
    archivedAt: number;
    sessionIds: string[];
} | null;
export declare const parseArchivedSubmodules: (message: string) => {
    path: string;
    head: string;
    branch: string;
    snapshot: string;
    branches: {
        name: string;
        commit: string;
        remote: string;
        merge: string;
    }[];
    tags: {
        name: string;
        object: string;
    }[];
    stash: {
        commit: string;
        message: string;
    }[];
    remotes: {
        name: string;
        url: string;
    }[];
}[];
export declare const formatWorktreeArchiveMessage: (record: WorktreeArchiveRecord, submodules?: SubmoduleRecord[]) => string;
export {};
