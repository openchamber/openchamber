import type { SourceControlReviewSummary } from '@openchamber/sdk';
import { resolveGitLabProjectsFromDirectory } from './repo.js';
import type { SourceControlMutationTarget, SourceControlProjectRef } from '@openchamber/sdk';
import type { ProviderReadContext } from '../source-control/provider-contract.js';
import type { reviewCommentPosition } from '../source-control/review-position.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { createGitLabClient, createGitLabDownloader, GitLabDownloadOptions } from './client.js';
import type { GitLabMappedProject } from './mappers.js';
type Client = ReturnType<typeof createGitLabClient>;
type Selector = Pick<SourceControlProjectRef, 'owner' | 'name'> | null | undefined;
type Remote = string | undefined;
type ReadOptions = {
    remote?: Remote;
    linked?: boolean | undefined;
    includeReferences?: boolean | undefined;
    requireComplete?: boolean | undefined;
    constrainToPrimary?: boolean | undefined;
    requireNetwork?: boolean | undefined;
    project?: Selector;
};
type ListOptions = {
    labels?: string[] | undefined;
    state?: string | undefined;
    people?: string | undefined;
    remote?: Remote;
    page?: number | undefined;
    query?: string | undefined;
};
type Context = Pick<ProviderReadContext, 'directory' | 'repositoryId' | 'bindingRevision' | 'primaryRemote'>;
type Coordinates = {
    [K in 'number' | 'head' | 'base' | 'headSha']?: SourceControlMutationTarget[K] | undefined;
};
type Expected = Coordinates & {
    project: NonNullable<Selector>;
};
type NumberedTarget = {
    projectId: string;
    number: number;
};
type CreateTarget = {
    sourceProjectId: string;
    targetProjectId: string;
};
type ExistingMutation = {
    providerTarget: NumberedTarget;
    targetProject: SourceControlProjectRef;
    expectedTarget?: Coordinates;
    number?: number;
};
type CreateMutation = {
    providerTarget: CreateTarget;
    targetProject: SourceControlProjectRef;
    expectedTarget?: Coordinates;
};
type TitleBody = {
    title: string;
    body?: string | undefined;
};
type CreateFields = TitleBody & {
    head: string;
    base: string;
    draft: boolean;
};
type ContextOptions = ReadOptions & {
    includeDiff?: boolean | undefined;
    includeCIDetails?: boolean | undefined;
    includeTimeline?: boolean | undefined;
};
type WithTarget = {
    providerTarget: NumberedTarget;
};
type WithBody = {
    body: string;
};
type WithComment = {
    commentId: string;
};
type Position = ReturnType<typeof reviewCommentPosition>;
type Ref = {
    owner: string;
    repo: string;
    number: number;
};
export interface GitLabResourceOptions {
    origin: string;
    client: Client;
    download?: ReturnType<typeof createGitLabDownloader>;
    resolveProjects?: typeof resolveGitLabProjectsFromDirectory;
    canonicalReads?: boolean;
    providerUserId?: string;
}
export declare function createGitLabResourceService({ origin, client, download, resolveProjects, canonicalReads, providerUserId }: GitLabResourceOptions): {
    dismissReview: (payload: {
        providerTarget: {
            projectId: string;
            number: number;
        };
    }) => Promise<{}>;
    reconcileReviewDismiss: (providerTarget: {
        projectId: string;
        number: number;
    }) => Promise<{
        state: string;
        result?: object;
    }>;
    setIssueAssignees(payload: {
        assignees: string[];
        providerTarget: {
            projectId: string;
            number: number;
        };
        targetProject: SourceControlProjectRef;
    }): Promise<{}>;
    reconcileIssueAssignees(providerTarget: {
        projectId: string;
        number: number;
    }, assignees: string[]): Promise<{
        state: string;
        result?: object;
    }>;
    setChangeRequestBase(payload: {
        base: string;
        providerTarget: {
            projectId: string;
            number: number;
        };
        targetProject: SourceControlProjectRef;
        expectedTarget: SourceControlMutationTarget;
    }): Promise<{}>;
    reconcileChangeRequestBase(providerTarget: {
        projectId: string;
        number: number;
    }, base: string): Promise<{
        state: string;
        result?: object;
    }>;
    rebaseChangeRequest({ providerTarget }: {
        providerTarget: {
            projectId: string;
            number: number;
        };
    }): Promise<{}>;
    reconcileRebaseMutation(providerTarget: {
        projectId: string;
        number: number;
    }): Promise<{
        state: string;
        result?: object;
    }>;
    resolveCreateMutation(context: Context, expected: Expected, options?: {
        remote?: Remote;
        headRemote?: Remote;
    }): Promise<{
        providerTarget: {
            sourceProjectId: any;
            targetProjectId: any;
        };
        target: SourceControlMutationTarget;
    }>;
    resolveChangeRequestMutation: (context: Context, expected: Expected & {
        number: number;
    }) => Promise<{
        providerTarget: {
            projectId: any;
            number: number;
        };
        request: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        target: SourceControlMutationTarget;
    }>;
    resolveIssueMutation(context: Context, expected: Expected & {
        number: number;
    }): Promise<{
        providerTarget: {
            projectId: any;
            number: number;
        };
        target: SourceControlMutationTarget;
    }>;
    setChangeRequestState(payload: ExistingMutation & {
        state: string;
    }): Promise<{
        state: "closed" | "merged" | "open";
    }>;
    setIssueState(payload: ExistingMutation & {
        state: string;
    }): Promise<{
        state: "closed" | "open";
    }>;
    updateIssue(payload: ExistingMutation & TitleBody): Promise<{}>;
    listLabels(directory: string, selector?: Selector, remote?: Remote): Promise<({
        name: string;
        color: string;
    } | {
        color?: undefined;
        name: string;
    })[]>;
    readUpload(directory: string, selector: Selector, remote: Remote, { secret, filename, range, signal, linked }: GitLabDownloadOptions & {
        secret: string;
        filename: string;
        linked?: boolean | undefined;
    }): Promise<Response>;
    listReviewerCandidates(directory: string, selector?: Selector, remote?: Remote, role?: 'assignee' | 'reviewer'): Promise<({
        id: string;
        login: string;
        avatarUrl: string;
    } | {
        avatarUrl?: undefined;
        id: string;
        login: string;
    })[]>;
    replyToThread(payload: WithTarget & WithBody & {
        threadId: string;
    }): Promise<{}>;
    resolveThread(payload: WithTarget & {
        threadId: string;
        resolved: boolean;
    }): Promise<{}>;
    startThread(payload: WithTarget & WithBody): Promise<{}>;
    reviewState(directory: string, number: number, project?: Selector, remote?: Remote): Promise<{
        connected: boolean;
        viewerIsAuthor: boolean;
        headSha: string | number | boolean | JsonValue[] | JsonObject | undefined;
        draft: {
            id: string;
            body: string;
            comments: any;
        } | null;
        threads: any;
        truncated: boolean;
    }>;
    addReviewComment({ providerTarget, position, body }: WithTarget & WithBody & {
        position: Position;
    }): Promise<{}>;
    updateReviewComment({ providerTarget, commentId, body }: WithTarget & WithComment & WithBody): Promise<{}>;
    deleteReviewComment({ providerTarget, commentId }: WithTarget & WithComment): Promise<{}>;
    discardReview({ providerTarget }: WithTarget): Promise<{}>;
    reconcileThreadResolve(providerTarget: NumberedTarget, threadId: string, resolved: boolean): Promise<{
        state: string;
        result: {};
    } | {
        result?: {};
        state: string;
    }>;
    setLabels(payload: WithTarget & {
        labels: string[];
        kind: string;
    }): Promise<{}>;
    setReviewers(payload: ExistingMutation & {
        reviewers: string[];
    }): Promise<{}>;
    reconcileSetMutation(providerTarget: NumberedTarget, kind: string, names: string[]): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    reconcileIssueUpdate(providerTarget: NumberedTarget, { title, body }: TitleBody): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    reconcileStateMutation(providerTarget: NumberedTarget, kind: string, state: string): Promise<{
        state: string;
        result: {
            state: "closed" | "merged" | "open";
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
    commentChangeRequest(payload: WithTarget & WithBody): Promise<void>;
    commentIssue(payload: WithTarget & WithBody): Promise<void>;
    updateChangeRequestComment(payload: WithTarget & WithComment & WithBody): Promise<{}>;
    deleteChangeRequestComment(payload: WithTarget & WithComment): Promise<{}>;
    reconcileChangeRequestComment(providerTarget: NumberedTarget, action: 'update' | 'delete', input: WithComment & {
        body?: string;
    }): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    updateIssueComment(payload: WithTarget & WithComment & WithBody): Promise<{}>;
    deleteIssueComment(payload: WithTarget & WithComment): Promise<{}>;
    reconcileIssueComment(providerTarget: NumberedTarget, action: 'update' | 'delete', input: WithComment & {
        body?: string;
    }): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    reviewChangeRequest(payload: ExistingMutation & {
        expectedTarget: Coordinates;
        verdict: string;
        body?: string | undefined;
    }): Promise<{
        commented: boolean;
    }>;
    reconcileCreateMutation(providerTarget: CreateTarget, target: SourceControlMutationTarget): Promise<{
        state: string;
        result: {};
    } | {
        result?: {};
        state: string;
    }>;
    reconcileChangeRequestMutation(providerTarget: NumberedTarget, kind: string): Promise<{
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
    changeRequestStatus(directory: string, branch: string, remote?: Remote): Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        project: GitLabMappedProject;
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
        project: GitLabMappedProject;
        branch: string;
        changeRequest: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        ci: {
            summary: import("./mappers.js").GitLabMappedCISummary;
            runs: import("./mappers.js").GitLabMappedCIRun[];
        } | null;
        canMerge: boolean;
        resolvedRemoteName: string | null;
        defaultBranch: string | null;
    }>;
    createChangeRequest(payload: CreateMutation & CreateFields): Promise<{}>;
    updateChangeRequest(payload: ExistingMutation & TitleBody): Promise<{}>;
    mergeChangeRequest(payload: ExistingMutation & {
        method: string;
    }): Promise<{
        merged: boolean;
        message: string | number | true | JsonValue[] | JsonObject | undefined;
    }>;
    readyChangeRequest(payload: ExistingMutation): Promise<{
        ready: boolean;
    }>;
    draftChangeRequest(payload: ExistingMutation): Promise<{
        draft: boolean;
    }>;
    listChangeRequests(directory: string, options?: ListOptions): Promise<{
        items: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>[];
        page: number;
        hasMore: boolean;
    }>;
    changeRequestContext(directory: string, number: number, options?: ContextOptions): Promise<{
        reviews?: undefined;
        branchWriteAccess?: boolean;
        identity: {
            provider: string;
            instance: string;
        };
        project: GitLabMappedProject;
        changeRequest: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        issueComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        reviewComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        files: import("./mappers.js").GitLabMappedDiff[];
        diff: string;
        ci: any;
        canDismissReviews: boolean;
        reviewers: import("./mappers.js").GitLabMappedUser[];
        verdicts: import("./mappers.js").GitLabMappedVerdict[];
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    } | {
        reviews: SourceControlReviewSummary[];
        branchWriteAccess?: boolean;
        identity: {
            provider: string;
            instance: string;
        };
        project: GitLabMappedProject;
        changeRequest: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        issueComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        reviewComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        files: import("./mappers.js").GitLabMappedDiff[];
        diff: string;
        ci: any;
        canDismissReviews: boolean;
        reviewers: import("./mappers.js").GitLabMappedUser[];
        verdicts: import("./mappers.js").GitLabMappedVerdict[];
        commits: {
            sha: string;
            headline: string;
            authorName: string | null;
            committedAt: string | null;
            url: string | null;
        }[];
        commitsComplete: boolean;
    } | ({
        reviews?: undefined;
        identity: {
            provider: string;
            instance: string;
        };
        project: GitLabMappedProject;
        changeRequest: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        issueComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        reviewComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        files: import("./mappers.js").GitLabMappedDiff[];
        diff: string;
        ci: any;
        canDismissReviews: boolean;
        reviewers: import("./mappers.js").GitLabMappedUser[];
        verdicts: import("./mappers.js").GitLabMappedVerdict[];
    } & {
        branchWriteAccess?: boolean;
    }) | ({
        reviews: SourceControlReviewSummary[];
        identity: {
            provider: string;
            instance: string;
        };
        project: GitLabMappedProject;
        changeRequest: import("./mappers.js").GitLabMappedMergeRequest<GitLabMappedProject>;
        issueComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        reviewComments: {
            provider: string;
            instance: string;
            id: string;
            url: JsonValue;
            body: string;
            author?: import("./mappers.js").GitLabMappedUser;
            createdAt?: string;
            updatedAt?: string;
            thread?: import("./mappers.js").GitLabMappedThread;
            path?: unknown;
            line?: number;
            canUpdate: boolean;
            canDelete: boolean;
        }[];
        files: import("./mappers.js").GitLabMappedDiff[];
        diff: string;
        ci: any;
        canDismissReviews: boolean;
        reviewers: import("./mappers.js").GitLabMappedUser[];
        verdicts: import("./mappers.js").GitLabMappedVerdict[];
    } & {
        branchWriteAccess?: boolean;
    })>;
    listIssues(directory: string, options?: ListOptions): Promise<{
        items: import("./mappers.js").GitLabMappedIssue<GitLabMappedProject>[];
        page: number;
        hasMore: boolean;
    }>;
    getIssue(directory: string, number: number, selector?: Selector, remote?: Remote, { linked, includeReferences }?: ReadOptions): Promise<(import("./mappers.js").GitLabMappedIssue<GitLabMappedProject> & {
        writeAccess?: boolean;
    }) | (import("./mappers.js").GitLabMappedIssue<GitLabMappedProject> & {
        writeAccess?: boolean;
    } & Partial<{
        references?: import("./references.js").GitLabReferenceLink[];
    }>)>;
    changeRequestPatch(directory: string, number: number, options?: ReadOptions): Promise<{
        patch: string;
        meta: {
            owner: any;
            repo: any;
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
    liveSummaries({ refs, issueRefs, details }: {
        refs?: Ref[] | undefined;
        issueRefs?: Ref[] | undefined;
        details?: boolean | undefined;
    }): Promise<{
        summaries: {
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
        }[];
        issueSummaries: {
            owner: string;
            repo: string;
            number: number;
            title: string;
            state: string;
        }[];
    }>;
    issueComments(directory: string, number: number, selector?: Selector, remote?: Remote, { linked }?: ReadOptions): Promise<{
        provider: string;
        instance: string;
        id: string;
        url: JsonValue;
        body: string;
        author?: import("./mappers.js").GitLabMappedUser;
        createdAt?: string;
        updatedAt?: string;
        thread?: import("./mappers.js").GitLabMappedThread;
        path?: unknown;
        line?: number;
        canUpdate: boolean;
        canDelete: boolean;
    }[]>;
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
        upstream: GitLabMappedProject;
    }>;
    projectBranches(directory: string, selector?: Selector, remote?: Remote): Promise<string[]>;
};
export {};
