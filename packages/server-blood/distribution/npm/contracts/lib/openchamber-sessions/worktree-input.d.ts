interface PullRequestInput {
    number: number;
    name?: string;
    branchName?: string;
}
interface WorktreeInput {
    mode: 'new' | 'existing';
    name: string;
    branchName?: string;
    startRef?: string;
    existingBranch?: string;
    setUpstream?: boolean;
}
interface WorktreeFields {
    name?: unknown;
    branchName?: unknown;
    startRef?: unknown;
    existingBranch?: unknown;
}
interface WorktreeRequestPayload {
    pullRequest?: unknown;
    worktree?: unknown;
    setUpstream?: unknown;
}
export declare const worktreeFields: (payload: Pick<WorktreeRequestPayload, 'worktree'> | null | undefined) => WorktreeFields | undefined;
export declare const resolvePullRequestInput: (payload: WorktreeRequestPayload) => PullRequestInput | null;
export declare const assertExistingBranchAvailable: (isAvailableLocally: (directory: string, existingBranch: string) => Promise<boolean>, directory: string, existingBranch: string) => Promise<void>;
export declare const resolveWorktreeInputIn: (payload: WorktreeRequestPayload, directory: string) => Promise<import("../node-self/satellite.js").SatelliteWorktreeInput | WorktreeInput | null>;
export {};
