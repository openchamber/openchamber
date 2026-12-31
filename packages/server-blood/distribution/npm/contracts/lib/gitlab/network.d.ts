export type GitLabFailureKind = 'unreachable' | 'invalid-token' | 'unavailable' | 'temporarily-unavailable' | 'provider-error';
export declare class GitLabRequestError extends Error {
    kind: GitLabFailureKind;
    status: number | null;
    constructor(kind: GitLabFailureKind, cause: unknown, status?: number | null);
}
export declare function classifyGitLabFailure(cause: unknown): GitLabFailureKind;
export declare function fetchWithTimeout(fetchImpl: typeof fetch, url: string, init?: RequestInit, timeoutMs?: number): Promise<Response>;
