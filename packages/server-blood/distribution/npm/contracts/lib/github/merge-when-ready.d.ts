import type { Octokit } from '@octokit/rest';
interface MergeProject {
    owner: string;
    name: string;
}
interface MergeTarget {
    number?: number;
    base?: string;
    headSha?: string;
}
export declare function readWaitingMerge(octokit: Octokit, project: MergeProject, target: MergeTarget): Promise<{
    pull: {
        id: string;
        state: "CLOSED" | "MERGED" | "OPEN";
        headRefOid: string;
        mergeable: string;
        mergeStateStatus: string;
        isInMergeQueue: boolean;
        autoMergeRequest: {
            enabledAt: string;
            mergeMethod: string;
        } | null;
    };
    hasQueue: boolean;
}>;
export declare function enableMergeWhenReady(octokit: Octokit, project: MergeProject, target: MergeTarget, method: string): Promise<{
    merged: boolean;
    outcome: 'queued';
} | {
    merged: boolean;
    outcome: 'auto-merge';
} | null>;
export declare function cancelWaitingMerge(octokit: Octokit, project: MergeProject, target: MergeTarget): Promise<{
    merged: boolean;
    outcome?: undefined;
} | {
    merged: boolean;
    outcome: 'cancelled';
}>;
export {};
