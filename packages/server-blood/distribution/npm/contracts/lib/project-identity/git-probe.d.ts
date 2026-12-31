import { type ProjectIdentity } from './identity.js';
export interface GitRunResult {
    success: boolean;
    stdout: string;
    message?: string;
    timedOut?: boolean;
    spawnFailed?: boolean;
}
export interface GitConfigStamp {
    path: string;
    mtimeMs: number;
    size: number;
}
export type IdentityProbe = {
    status: 'resolved';
    identity: ProjectIdentity;
    gitConfig: GitConfigStamp | null;
} | {
    status: 'failed';
    reason: string;
};
export interface GitProbeDependencies {
    runGit: (cwd: string, args: string[], options: {
        timeoutMs: number;
    }) => Promise<GitRunResult>;
    resolveSshHostName: (alias: string) => Promise<string | null>;
    realpath: (value: string) => Promise<string>;
    statGitConfig: (configPath: string) => Promise<GitConfigStamp | null>;
    path: {
        relative: (from: string, to: string) => string;
        join: (...parts: string[]) => string;
        isAbsolute: (value: string) => boolean;
        resolve: (...parts: string[]) => string;
    };
    timeoutMs?: number;
}
export declare const createGitIdentityProbe: (deps: GitProbeDependencies) => {
    probe: (directory: string, pathId: string) => Promise<IdentityProbe>;
};
