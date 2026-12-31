import type { GitCommandResult, WorktreeEntry } from './service-contracts.js';
type RunGit = (cwd: string, args: string[]) => Promise<GitCommandResult>;
export declare const readBranchAfterRebaseOrBisect: (worktree: string, runGit: RunGit) => Promise<string>;
export declare const readWorktreeOwnBranches: (entries: readonly WorktreeEntry[], runGit: RunGit) => Promise<string[]>;
export declare const readBranchConfigRecords: (repositoryDirectory: string, pattern: string, runGit: RunGit) => Promise<string[]>;
export {};
