import type { SourceControlReviewSummary } from '@openchamber/sdk';
import { type GiteaProject } from './mappers.js';
import { resolveGiteaReposFromDirectory } from './repo.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { ProviderMutationContext, ProviderReadContext } from '../source-control/provider-contract.js';
import type { reviewCommentPosition } from '../source-control/review-position.js';
import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { createGiteaClient } from './client.js';
export interface GiteaResourceOptions {
    origin: string;
    client: ReturnType<typeof createGiteaClient>;
    resolveRepos?: typeof resolveGiteaReposFromDirectory;
    provider?: string;
    providerLabel?: string;
    sshUrl?: string | null;
}
type Input = JsonValue | undefined;
type Repository = Pick<GiteaProject, 'owner' | 'name'>;
type Repo = {
    raw: JsonObject & {
        id: number;
    };
    project: GiteaProject;
};
type Remote = string | null | undefined;
type Selector = Repository | null | undefined;
type ReadOptions = {
    remote?: Remote;
    linked?: boolean | undefined;
    project?: Selector;
    includeReferences?: boolean | undefined;
};
type Ref = {
    owner: string;
    repo: string;
    number: number;
};
type ListOptions = {
    labels?: string[] | undefined;
    page?: number | undefined;
    remote?: Remote;
    people?: string | undefined;
    query?: string | undefined;
    state?: string | undefined;
};
type Coordinates = {
    [K in 'number' | 'head' | 'base' | 'headSha']?: SourceControlMutationTarget[K] | undefined;
};
type Context = Pick<ProviderReadContext, 'directory' | 'repositoryId' | 'bindingRevision' | 'primaryRemote'>;
type ProviderRepo = Repository & {
    repoId: number;
};
type ExistingTarget = ProviderRepo & {
    number: number;
};
type CreateTarget = ProviderRepo & {
    sourceRepoId: number;
    sourceOwner: string;
};
type MutationCall = {
    providerTarget: ExistingTarget;
    expectedTarget: Coordinates;
};
type TitleBody = {
    title: string;
    body?: string | undefined;
};
type WithTarget = Pick<MutationCall, 'providerTarget'>;
type WithComment = {
    commentId: string;
};
type WithBody = {
    body: string;
};
declare const REVIEW_EVENTS: Readonly<{
    approve: "APPROVED";
    'request-changes': "REQUEST_CHANGES";
    comment: "COMMENT";
}>;
export declare function createGiteaResourceService({ origin, client, resolveRepos, provider, providerLabel, sshUrl, }: GiteaResourceOptions): {
    setIssueAssignees({ providerTarget, assignees }: {
        providerTarget: {
            owner: string;
            name: string;
        } & {
            repoId: number;
        } & {
            number: number;
        };
        assignees: string[];
    }): Promise<{}>;
    reconcileIssueAssignees(providerTarget: {
        owner: string;
        name: string;
    } & {
        repoId: number;
    } & {
        number: number;
    }, assignees: string[]): Promise<{
        state: string;
        result?: object;
    }>;
    setChangeRequestBase({ providerTarget, base, expectedTarget }: {
        providerTarget: {
            owner: string;
            name: string;
        } & {
            repoId: number;
        } & {
            number: number;
        };
        base: string;
        expectedTarget: {
            number?: number | undefined;
            head?: string | undefined;
            base?: string | undefined;
            headSha?: string | undefined;
        };
    }): Promise<{}>;
    reconcileChangeRequestBase(providerTarget: {
        owner: string;
        name: string;
    } & {
        repoId: number;
    } & {
        number: number;
    }, base: string): Promise<{
        state: string;
        result?: object;
    }>;
    updateChangeRequestBranch({ providerTarget, expectedHeadSha, expectedTarget }: {
        providerTarget: {
            owner: string;
            name: string;
        } & {
            repoId: number;
        } & {
            number: number;
        };
        expectedHeadSha: string;
        expectedTarget: {
            number?: number | undefined;
            head?: string | undefined;
            base?: string | undefined;
            headSha?: string | undefined;
        };
    }): Promise<{}>;
    reconcileChangeRequestBranch(providerTarget: {
        owner: string;
        name: string;
    } & {
        repoId: number;
    } & {
        number: number;
    }, _expectedHeadSha: string): Promise<{
        state: string;
        result?: object;
    }>;
    listReviewerCandidates(directory: string, selector: {
        owner: string;
        name: string;
    } | null | undefined, remote: string | null | undefined, { role }?: {
        role?: 'assignee' | 'reviewer';
    }): Promise<({
        id: string;
        login: string;
        avatarUrl: string;
    } | {
        avatarUrl?: undefined;
        id: string;
        login: string;
    })[]>;
    listReferenceCandidates(directory: string, options: import("./references-across.js").CandidateOptions): Promise<import("./references-across.js").CandidatePage>;
    readPullDetail(repo: {
        owner: string;
        name: string;
    }, number: number): Promise<JsonObject>;
    dismissReview: (payload: {
        providerTarget: ExistingTarget;
        reviewId: string;
        dismissed: boolean;
        message?: string | undefined;
    }) => Promise<{}>;
    reconcileReviewDismiss: (providerTarget: ExistingTarget, reviewId: string, dismissed: boolean) => Promise<{
        state: string;
        result?: object;
    }>;
    changeRequestStatus(directory: string, branch: string, remote?: Remote): Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        branch: string;
        changeRequest: null;
        resolvedRemoteName: string | null;
        defaultBranch: string | null;
        ci?: undefined;
        canMerge?: undefined;
    } | {
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        branch: string;
        changeRequest: import("./mappers.js").GiteaPull;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
        canMerge: boolean;
        resolvedRemoteName: string | null;
        defaultBranch: string | null;
    }>;
    listChangeRequests(directory: string, options?: ListOptions): Promise<{
        items: import("./mappers.js").GiteaPull[];
        page: number;
        hasMore: boolean;
    }>;
    changeRequestContext(directory: string, number: number, options?: ReadOptions & {
        includeDiff?: boolean | undefined;
        includeTimeline?: boolean | undefined;
    }): Promise<{
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        canDismissReviews?: undefined;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
    } | {
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        canDismissReviews: boolean;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
    } | {
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        references?: import("./references.js").GiteaReferenceLink[];
        canDismissReviews?: undefined;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    } | {
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        references?: import("./references.js").GiteaReferenceLink[];
        canDismissReviews: boolean;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    } | {
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        reviews: SourceControlReviewSummary[];
        reviewerStates: import("./mappers.js").GiteaReviewerState[];
        references?: import("./references.js").GiteaReferenceLink[];
        canDismissReviews?: undefined;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    } | {
        branchWriteAccess?: boolean;
        reviewers: import("./mappers.js").GiteaUser[];
        verdicts: import("./mappers.js").GiteaVerdict[];
        reviews: SourceControlReviewSummary[];
        reviewerStates: import("./mappers.js").GiteaReviewerState[];
        references?: import("./references.js").GiteaReferenceLink[];
        canDismissReviews: boolean;
        identity: {
            provider: string;
            instance: string;
        };
        project: GiteaProject;
        changeRequest: import("./mappers.js").GiteaPull;
        issueComments: import("./mappers.js").GiteaComment[];
        reviewComments: import("./mappers.js").GiteaComment[];
        files: import("./mappers.js").GiteaChangedFile[];
        diff: string | null;
        ci: {
            summary: {
                state: "failure" | "pending" | "success" | "unknown";
                total: number;
                success: number;
                failure: number;
                pending: number;
            };
            runs: import("./mappers.js").GiteaCheckRun[];
        } | null;
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    }>;
    listIssues(directory: string, options?: ListOptions): Promise<{
        items: import("./mappers.js").GiteaIssue[];
        page: number;
        hasMore: boolean;
    }>;
    getIssue(directory: string, number: number, selector?: Selector, remote?: Remote, { linked, includeReferences }?: ReadOptions): Promise<import("./mappers.js").GiteaIssue | (import("./mappers.js").GiteaIdentity & {
        id: string;
        number: number;
        project: GiteaProject;
        title: string;
        url: string;
        body?: string;
        author?: import("./mappers.js").GiteaUser;
        labels: import("./mappers.js").GiteaLabel[];
        createdAt?: string;
        updatedAt?: string;
    } & {
        state: 'open' | 'closed';
        assignees?: import("./mappers.js").GiteaUser[];
    } & Partial<{
        references?: import("./references.js").GiteaReferenceLink[];
    }>)>;
    issueComments(directory: string, number: number, selector?: Selector, remote?: Remote, { linked }?: ReadOptions): Promise<import("./mappers.js").GiteaComment[]>;
    projectUpstream(directory: string, remote?: Remote): Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        isFork: boolean;
        upstream: null;
    } | {
        identity: {
            provider: string;
            instance: string;
        };
        isFork: boolean;
        upstream: GiteaProject;
    }>;
    projectBranches(directory: string, selector?: Selector, remote?: Remote): Promise<string[]>;
    listLabels(directory: string, selector?: Selector, remote?: Remote): Promise<({
        name: string;
        color: string;
    } | {
        color?: undefined;
        name: string;
    })[]>;
    changeRequestPatch(directory: string, number: number, { project, remote, linked }?: ReadOptions): Promise<{
        patch: string;
        meta: {
            owner: string;
            repo: string;
            number: number;
        };
    }>;
    changeRequestFileContents(directory: string, number: number, { project, remote, path, previousPath, status, binary, linked }: ReadOptions & {
        path: string;
        previousPath?: string | undefined;
        status?: string | undefined;
        binary?: boolean | undefined;
    }): Promise<{
        original: string;
        modified: string;
    }>;
    liveSummaries({ refs, issueRefs }: {
        refs?: Ref[] | undefined;
        issueRefs?: Ref[] | undefined;
    }): Promise<{
        summaries: ({
            owner: string;
            repo: string;
        } & {
            number: number;
            state: "closed" | "merged" | "open";
            draft: boolean;
            title: string;
            mergeable: boolean | null;
            mergeableState: "clean" | "dirty" | null;
            checks: import("./mappers.js").GiteaCheckSummary | null;
            headSha?: string;
            base?: string;
        })[];
        issueSummaries: {
            owner: string;
            repo: string;
            number: number;
            title: string;
            state: string;
        }[];
    }>;
    findChangeRequest(directory: string, number: number, selector?: Selector, remote?: Remote): Promise<{
        target: Repo;
        request: import("./mappers.js").GiteaPull;
        headProject: GiteaProject | null;
    }>;
    resolveCreateMutation(context: Context, expected: ProviderMutationContext['target'], options?: {
        remote?: Remote;
        headRemote?: Remote;
    }): Promise<{
        providerTarget: {
            sourceRepoId: number;
            sourceOwner: string;
            repoId: number;
            owner: string;
            name: string;
        };
        target: SourceControlMutationTarget;
    }>;
    resolveChangeRequestMutation(context: Context, expected: ProviderMutationContext['target'] & {
        number: number;
    }): Promise<{
        providerTarget: {
            repoId: number;
            owner: string;
            name: string;
            number: number;
        };
        target: SourceControlMutationTarget;
    }>;
    resolveIssueMutation(context: Context, expected: ProviderMutationContext['target'] & {
        number: number;
    }): Promise<{
        providerTarget: {
            repoId: number;
            owner: string;
            name: string;
            number: number;
        };
        target: SourceControlMutationTarget;
    }>;
    createChangeRequest({ providerTarget, title, body, draft, head, base, expectedTarget }: TitleBody & {
        providerTarget: CreateTarget;
        draft: boolean;
        head: string;
        base: string;
        expectedTarget: Coordinates;
    }): Promise<{
        number: number;
    }>;
    reconcileCreateMutation(providerTarget: CreateTarget, target: Coordinates): Promise<{
        state: string;
        result: {
            number: JsonValue | undefined;
        };
    } | {
        result?: undefined;
        state: string;
    }>;
    updateChangeRequest({ providerTarget, title, body, expectedTarget }: MutationCall & TitleBody): Promise<{}>;
    updateIssue({ providerTarget, expectedTarget, title, body }: MutationCall & TitleBody): Promise<{}>;
    mergeChangeRequest({ providerTarget, method, expectedTarget }: MutationCall & {
        method: string;
    }): Promise<{
        merged: boolean;
    }>;
    readyChangeRequest({ providerTarget, expectedTarget }: MutationCall): Promise<{
        ready: boolean;
    }>;
    draftChangeRequest({ providerTarget, expectedTarget }: MutationCall): Promise<{
        draft: boolean;
    }>;
    setState({ providerTarget, state, kind }: WithTarget & {
        state: string;
        kind: string;
    }): Promise<{
        state: string;
    }>;
    reconcileStateMutation(providerTarget: ExistingTarget, kind: string, state: string): Promise<{
        state: string;
        result: {
            state: string;
            failureStatus?: undefined;
            failureCode?: undefined;
        };
    } | {
        state: string;
        result: {
            state?: undefined;
            failureStatus: number;
            failureCode: string;
        };
    } | {
        result?: undefined;
        state: string;
    }>;
    reconcileIssueUpdate(providerTarget: ExistingTarget, title: string, body?: string): Promise<{
        state: string;
        result: {};
    } | {
        result?: {};
        state: string;
    }>;
    reconcileIssueCommentUpdate(providerTarget: ExistingTarget, commentId: string, body: string): Promise<{
        state: string;
        result: {};
    } | {
        result?: {};
        state: string;
    }>;
    reconcileIssueCommentDelete(providerTarget: ExistingTarget, commentId: string): Promise<{
        state: string;
        result: {};
    } | {
        result?: {};
        state: string;
    }>;
    reconcileChangeRequestMutation(providerTarget: ExistingTarget, kind: string): Promise<{
        state: string;
        result?: undefined;
    } | {
        state: string;
        result: {
            merged: boolean;
            failureStatus?: undefined;
            failureCode?: undefined;
            ready?: undefined;
            draft?: undefined;
        };
    } | {
        state: string;
        result: {
            merged?: undefined;
            failureStatus: number;
            failureCode: string;
            ready?: undefined;
            draft?: undefined;
        };
    } | {
        state: string;
        result: {
            merged?: undefined;
            failureStatus?: undefined;
            failureCode?: undefined;
            ready: boolean;
            draft?: undefined;
        };
    } | {
        state: string;
        result: {
            merged?: undefined;
            failureStatus?: undefined;
            failureCode?: undefined;
            ready?: undefined;
            draft: boolean;
        };
    }>;
    setLabels({ providerTarget, labels }: WithTarget & {
        labels: string[];
    }): Promise<{}>;
    setReviewers({ providerTarget, reviewers }: WithTarget & {
        reviewers: string[];
    }): Promise<{}>;
    reconcileSetMutation(providerTarget: ExistingTarget, kind: string, names: string[]): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    comment({ providerTarget, body }: WithTarget & WithBody): Promise<{}>;
    updateIssueComment({ providerTarget, expectedTarget, commentId, body }: MutationCall & WithComment & WithBody): Promise<{}>;
    deleteIssueComment({ providerTarget, expectedTarget, commentId }: MutationCall & WithComment): Promise<{}>;
    reviewChangeRequest({ providerTarget, verdict, body, expectedTarget }: MutationCall & {
        verdict: keyof typeof REVIEW_EVENTS;
        body?: string | undefined;
    }): Promise<{
        commented: boolean;
    }>;
    reviewState(directory: string, number: number, project?: Selector, remote?: Remote): Promise<{
        connected: boolean;
        viewerIsAuthor: boolean;
        headSha: Input;
        draft: {
            id: string;
            body: string;
            comments: {
                path: JsonValue | undefined;
                side: string;
                line: JsonValue | undefined;
                startLine: null;
                id: string;
                body: JsonValue | undefined;
                author: {
                    login: string;
                    avatarUrl: string | undefined;
                } | null;
            }[];
        } | null;
        threads: {
            path: JsonValue | undefined;
            side: string;
            line: JsonValue | undefined;
            startLine: null;
            id: string;
            resolved: boolean;
            canReply: boolean;
            canResolve: boolean;
            comments: {
                id: string;
                body: JsonValue | undefined;
                createdAt: JsonValue | undefined;
                url: JsonValue | undefined;
                author: {
                    login: string;
                    avatarUrl: string | undefined;
                } | null;
            }[];
        }[];
        truncated: boolean;
    }>;
    addReviewComment({ providerTarget, position, body, expectedTarget }: MutationCall & WithBody & {
        position: ReturnType<typeof reviewCommentPosition>;
    }): Promise<{}>;
    updateReviewComment({ providerTarget, commentId, body }: WithTarget & WithComment & WithBody): Promise<{}>;
    deleteReviewComment({ providerTarget, commentId }: WithTarget & WithComment): Promise<{}>;
    discardReview({ providerTarget }: WithTarget): Promise<{}>;
};
export {};
