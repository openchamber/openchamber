import type { StartGit } from '../git-process/index.js';
interface WorkspaceFileNameIndexOptions {
    spawn: StartGit;
    resolveGitBinary: () => string | Promise<string>;
    ttlMs?: number;
    timeoutMs?: number;
    maxOutputBytes?: number;
    now?: () => number;
}
export declare const createWorkspaceFileNameIndex: ({ spawn, resolveGitBinary, ttlMs, timeoutMs, maxOutputBytes, now, }: WorkspaceFileNameIndexOptions) => {
    find: (directory: string, name: string) => Promise<string[] | null>;
    findLive: (directory: string, name: string) => Promise<string[] | null>;
};
export {};
