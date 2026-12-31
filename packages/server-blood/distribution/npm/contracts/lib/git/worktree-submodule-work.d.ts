import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';
export type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;
export interface SubmoduleWork {
    present: boolean;
    uncommitted: string[];
    unpushed: string[];
}
export declare const createSubmoduleWorkReader: (runGit: RunGit) => (worktreeDirectory: string) => Promise<SubmoduleWork>;
