import { z } from 'zod';
import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';
import type { createWorktreeSnapshots, WorktreeState } from './worktree-snapshot.js';
type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;
interface Dependencies {
    runGit: RunGit;
    getGitBinary: () => string;
    gitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
    snapshots: Pick<ReturnType<typeof createWorktreeSnapshots>, 'readState' | 'commit' | 'stageAgainWhatNeitherIndexNorFilesHold'>;
    commitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
    canonicalPath: (input: string) => Promise<string>;
}
declare const submoduleRecordSchema: z.ZodObject<{
    path: z.ZodString;
    head: z.ZodString;
    branch: z.ZodString;
    snapshot: z.ZodString;
    branches: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        commit: z.ZodString;
        remote: z.ZodString;
        merge: z.ZodString;
    }, z.core.$strip>>;
    tags: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        object: z.ZodString;
    }, z.core.$strip>>;
    stash: z.ZodArray<z.ZodObject<{
        commit: z.ZodString;
        message: z.ZodString;
    }, z.core.$strip>>;
    remotes: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        url: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const submoduleRecordsSchema: z.ZodArray<z.ZodObject<{
    path: z.ZodString;
    head: z.ZodString;
    branch: z.ZodString;
    snapshot: z.ZodString;
    branches: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        commit: z.ZodString;
        remote: z.ZodString;
        merge: z.ZodString;
    }, z.core.$strip>>;
    tags: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        object: z.ZodString;
    }, z.core.$strip>>;
    stash: z.ZodArray<z.ZodObject<{
        commit: z.ZodString;
        message: z.ZodString;
    }, z.core.$strip>>;
    remotes: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        url: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>>;
export type SubmoduleRecord = z.infer<typeof submoduleRecordSchema>;
export declare const createSubmoduleArchive: ({ runGit, getGitBinary, gitEnv, snapshots, commitEnv, canonicalPath }: Dependencies) => {
    archive: <Written>(primaryWorktree: string, id: string, worktreeDirectory: string, write: (state: WorktreeState, submodules: SubmoduleRecord[]) => Promise<Written>) => Promise<Written>;
    restore: (worktreeDirectory: string, primaryWorktree: string, id: string, readRecords: () => Promise<SubmoduleRecord[]>) => Promise<void>;
    discard: (primaryWorktree: string, id: string) => Promise<void>;
};
export {};
