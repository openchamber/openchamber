export interface GitLabTokenVerificationOptions {
    origin: string;
    token: string | undefined;
    fetch?: typeof fetch;
    timeoutMs?: number;
}
export declare function verifyGitLabToken({ origin, token, fetch: fetchImpl, timeoutMs }: GitLabTokenVerificationOptions): Promise<import("./user.js").GitLabUser>;
