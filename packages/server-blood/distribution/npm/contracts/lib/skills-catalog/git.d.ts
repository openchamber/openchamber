import type { createGitCredentialResolver } from '../git/credential-resolver.js';
export interface CatalogGitIdentity {
    credentialId?: string | undefined;
    endpoint?: string;
    anonymous?: boolean;
    transport?: string;
}
export interface CatalogGitOptions {
    cwd?: string;
    timeoutMs?: number;
    maxBuffer?: number;
    identity?: CatalogGitIdentity | null | undefined;
    credentialResolver?: ReturnType<typeof createGitCredentialResolver> | undefined;
}
export interface GitResult {
    ok: boolean;
    stdout: string;
    stderr: string;
    message?: string;
    code?: number | null;
    signal?: string | null;
}
interface CatalogCloneOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
    cloneUrl: string;
    tempDir: string;
    timeoutMs: number;
    ref?: string | null;
}
export type CatalogCloneResult = {
    ok: true;
} | {
    ok: false;
    error: GitResult;
};
export declare function looksLikeAuthError(message: string): boolean;
export declare function runGit(args: string[], options?: CatalogGitOptions): Promise<GitResult>;
export declare function assertGitAvailable(): Promise<{
    ok: true;
} | {
    ok: false;
    error: {
        kind: 'gitUnavailable';
        message: string;
    };
}>;
export declare function cloneRepo({ cloneUrl, identity, credentialResolver, tempDir, timeoutMs, ref }: CatalogCloneOptions): Promise<CatalogCloneResult>;
export {};
