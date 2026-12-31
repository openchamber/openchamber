import type { FileStatusResult, SimpleGit } from 'simple-git';
import type { GitCommandResult } from './service-contracts.js';
export type StatusLayout = {
    gitPaths: string[];
    unborn: boolean;
    headCommit: string | null;
};
export declare const runRepositoryProbe: (run: (args: string[]) => Promise<GitCommandResult>, withStatusLayout: boolean) => Promise<{
    result: GitCommandResult;
    statusLayout: null;
} | {
    result: {
        exitCode: number | null;
        stdout: string;
        stderr: string;
        message?: string;
        timedOut?: boolean;
        spawnFailed?: boolean;
        success: boolean;
    };
    statusLayout: StatusLayout;
}>;
export declare const readStatusLayoutSeparately: (repoRoot: string, git: SimpleGit, readHead: () => Promise<GitCommandResult>) => Promise<StatusLayout>;
export declare const readPorcelainStatus: (git: SimpleGit, args?: string[]) => Promise<{
    current: string | null;
    tracking: string | null;
    ahead: number;
    behind: number;
    files: FileStatusResult[];
    conflicted: string[];
}>;
export declare class NoWorkTreeError extends Error {
    readonly code = "GIT_REPOSITORY_UNREADABLE";
    constructor();
}
export declare const rejectNoWorkTree: (runGit: (args: string[]) => Promise<GitCommandResult>, error: Error) => Promise<never>;
