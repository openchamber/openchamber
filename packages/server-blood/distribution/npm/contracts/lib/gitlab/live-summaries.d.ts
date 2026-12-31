import type { createGitLabClient } from './client.js';
type Client = ReturnType<typeof createGitLabClient>;
type Reply = Awaited<ReturnType<Client['MergeRequests']['show']>>;
type Ref = {
    owner: string;
    repo: string;
    number: number;
};
export declare function liveMergeRequestSummary(ref: Ref, raw: Reply, sourceProjectPath?: string): {
    owner: string;
    repo: string;
    number: number;
    state: string;
    draft: boolean;
    title: string;
    mergeable: boolean | null;
    mergeableState: string | null;
    checks: {
        state: string;
        total: number;
        success: number;
        failure: number;
        pending: number;
    } | null;
} | null;
export declare function liveIssueSummary(ref: Ref, raw: Reply): {
    owner: string;
    repo: string;
    number: number;
    title: string;
    state: string;
} | null;
export {};
