import type { GitCommandResult } from './service-contracts.js';
type RunGit = (cwd: string, args: string[]) => Promise<GitCommandResult>;
export declare const findUnpickedCommits: (runGit: RunGit, { directory, base, commits }: {
    directory: string;
    base: string;
    commits: string[];
}) => Promise<string[]>;
export {};
