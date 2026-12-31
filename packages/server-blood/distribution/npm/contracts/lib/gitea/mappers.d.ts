import type { JsonValue } from '../shared/json-values.js';
export interface GiteaIdentity {
    provider: string;
    instance: string;
}
export interface GiteaProject extends GiteaIdentity {
    id: string;
    owner: string;
    name: string;
    url: string;
    cloneUrl?: string;
    sshUrl?: string;
    defaultBranch?: string;
    remoteName?: string;
}
export interface GiteaUser extends GiteaIdentity {
    id: string;
    username: string;
    avatarUrl?: string;
    name?: string;
    email?: string;
}
export type GiteaComment = GiteaIdentity & {
    id: string;
    url: string;
    body: string;
    canUpdate: boolean;
    canDelete: boolean;
    author?: GiteaUser;
    createdAt?: string;
    updatedAt?: string;
    path?: string;
    line?: number;
};
export type GiteaLabel = {
    name: string;
    color?: string;
};
type GiteaItem = GiteaIdentity & {
    id: string;
    number: number;
    project: GiteaProject;
    title: string;
    url: string;
    body?: string;
    author?: GiteaUser;
    labels: GiteaLabel[];
    createdAt?: string;
    updatedAt?: string;
};
export type GiteaPull = GiteaItem & {
    state: 'open' | 'closed' | 'merged';
    draft: boolean;
    base: string;
    head: string;
    headSha?: string;
    headLabel?: string;
    headProject?: GiteaProject;
    mergeable?: boolean;
    mergeableState?: 'clean' | 'dirty';
};
export type GiteaIssue = GiteaItem & {
    state: 'open' | 'closed';
    assignees?: GiteaUser[];
};
type GiteaRepoRef = {
    owner: string;
    repo: string;
};
export type GiteaCheckSummary = {
    state: 'failure' | 'pending' | 'success' | 'unknown';
    total: number;
    success: number;
    failure: number;
    pending: number;
    startedAt?: string;
};
export type GiteaCheckRun = GiteaIdentity & {
    id: string;
    name: string;
    status: 'in_progress' | 'completed';
    conclusion: 'success' | 'failure' | null;
    detailsUrl?: string;
    output?: {
        title: string;
    };
    startedAt?: string;
    completedAt?: string;
};
export declare const isDraftTitle: (title: string) => boolean;
export declare const asDraftTitle: (title: string) => string;
export declare const asReadyTitle: (title: string) => string;
export declare function mapGiteaUser(value: JsonValue | undefined, identity: GiteaIdentity): GiteaUser | null;
export declare function mapGiteaRepo(value: JsonValue | undefined, identity: GiteaIdentity, remoteName?: string): GiteaProject | null;
export declare const branchRepoId: (branch: JsonValue | undefined) => number | null;
export declare function mapGiteaPull(value: JsonValue | undefined, identity: GiteaIdentity, project: GiteaProject): GiteaPull | null;
export declare function mapGiteaIssue(value: JsonValue | undefined, identity: GiteaIdentity, project: GiteaProject): GiteaIssue | null;
export declare function mapGiteaComment(value: JsonValue | undefined, identity: GiteaIdentity, fallbackUrl?: string, viewer?: string | null): GiteaComment | null;
export declare function mapGiteaReviewComment(value: JsonValue | undefined, identity: GiteaIdentity, fallbackUrl?: string): GiteaComment | null;
export declare function mapGiteaReviewBody(value: JsonValue | undefined, identity: GiteaIdentity, fallbackUrl?: string): GiteaComment | null;
export type GiteaVerdict = {
    state: 'approved' | 'changes_requested';
    url: string;
    createdAt: string | null;
    author?: GiteaUser;
};
export declare const SUBMITTED_REVIEW_STATES: Pick<ReadonlySet<JsonValue | undefined>, 'has'>;
export type GiteaReviewerState = {
    user: GiteaUser;
    state: 'pending' | 'approved' | 'changes_requested' | 'commented' | 'dismissed';
};
export declare function mapGiteaReviewerStates(reviews: JsonValue[], requested: JsonValue | undefined, identity: GiteaIdentity): GiteaReviewerState[];
export declare function mapGiteaVerdict(value: JsonValue | undefined, identity: GiteaIdentity, fallbackUrl?: string): GiteaVerdict | null;
export declare function mapGiteaCommit(value: JsonValue | undefined): {
    sha: string;
    headline: string;
    authorName: string | null;
    committedAt: string | null;
    url: string | null;
} | null;
type GiteaFileStatus = 'added' | 'removed' | 'renamed' | 'modified';
export type GiteaChangedFile = {
    path: string;
    status: GiteaFileStatus;
    additions?: number;
    deletions?: number;
    changes?: number;
    patch?: string;
};
export declare function mapGiteaChangedFile(value: JsonValue | undefined): GiteaChangedFile | null;
export declare function splitUnifiedDiff(diff: JsonValue | undefined): Map<string, string>;
export declare function mapGiteaCI(combined: JsonValue | undefined, identity: GiteaIdentity): {
    summary: {
        state: "failure" | "pending" | "success" | "unknown";
        total: number;
        success: number;
        failure: number;
        pending: number;
    };
    runs: GiteaCheckRun[];
} | null;
export declare function liveChangeRequestSummary(ref: GiteaRepoRef, raw: JsonValue | undefined, ci: {
    summary: GiteaCheckSummary;
} | null): (GiteaRepoRef & {
    number: number;
    state: "closed" | "merged" | "open";
    draft: boolean;
    title: string;
    mergeable: boolean | null;
    mergeableState: "clean" | "dirty" | null;
    checks: GiteaCheckSummary | null;
    headSha?: string;
    base?: string;
}) | null;
export declare function liveIssueSummary(ref: GiteaRepoRef, raw: JsonValue | undefined): {
    owner: string;
    repo: string;
    number: number;
    title: string;
    state: string;
} | null;
export {};
