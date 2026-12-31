import { readLocalRevision as readLocalRevisionDefault, readUpstreamBranch as readUpstreamBranchDefault } from './local-revision.js';
import { mapGerritRelatedStack } from './mappers.js';
import { resolveGerritProjectsFromDirectory } from './repo.js';
import type { BindingMutationTarget } from '../source-control/binding-service-contracts.js';
import type { GerritChange, GerritComment, GerritFile, GerritIdentity, GerritJson, GerritProject, GerritQuery, GerritRevision, GerritReviewerState, GerritSubmitRequirement, GerritVoteLabel } from './contracts.js';
import type { ProviderReadContext } from '../source-control/provider-contract.js';
import type { ChangeRequestThreadSummary } from '../source-control/provider-contract.js';
import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { reviewCommentPosition } from '../source-control/review-position.js';
type Input = GerritJson | undefined;
type JsonObject = {
    [key: string]: GerritJson;
};
type Query = GerritQuery;
export interface GerritResourceClient {
    get(path: string, query?: Query): Promise<GerritJson>;
    page(path: string, query: Query, options: {
        start: number;
        limit: number;
        changes?: boolean;
    }): Promise<{
        items: GerritJson[];
        hasMore: boolean;
    }>;
    base64(path: string, query?: Query): Promise<Buffer>;
    post(path: string, body: GerritJson): Promise<GerritJson>;
    put(path: string, body: GerritJson): Promise<GerritJson>;
    delete(path: string): Promise<GerritJson>;
}
export interface GerritResourceOptions {
    origin: string;
    client: GerritResourceClient;
    reviewThreads?: {
        start: boolean;
        reply: boolean;
        resolve: boolean;
    } | undefined;
    resolveProjects?: typeof resolveGerritProjectsFromDirectory;
    readLocalRevision?: typeof readLocalRevisionDefault;
    readUpstreamBranch?: typeof readUpstreamBranchDefault;
}
type ProjectSelector = {
    owner: string;
    name: string;
};
type ProviderTarget = {
    project: string;
    number: number;
};
type MutationCall = {
    providerTarget: ProviderTarget;
    expectedTarget: SourceControlMutationTarget;
};
type ReadOptions = {
    project?: ProjectSelector | undefined;
    remote?: string | undefined;
    revision?: string | null | undefined;
    linked?: boolean | undefined;
};
type Stack = ReturnType<typeof mapGerritRelatedStack>;
export interface GerritChangeContext {
    identity: GerritIdentity;
    project: GerritProject;
    changeRequest: GerritChange;
    issueComments: GerritComment[];
    reviewComments: GerritComment[];
    files: Array<GerritFile & {
        patch?: string;
    }>;
    diff: string;
    ci: null;
    voteLabels: GerritVoteLabel[];
    submitRequirements: GerritSubmitRequirement[];
    revisions: GerritRevision[];
    reviewerStates?: GerritReviewerState[];
    stack?: Stack;
}
export declare function selectChangeForBranch(candidates: JsonObject[], { upstreamBranch, defaultBranch }: {
    upstreamBranch: string | null;
    defaultBranch: string | null;
}): JsonObject | null;
export declare function createGerritResourceService({ origin, client, reviewThreads, resolveProjects, readLocalRevision, readUpstreamBranch, }: GerritResourceOptions): {
    changeRequestStatus(directory: string, branch: string, remote?: string): Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        project: GerritProject;
        branch: string;
        resolvedRemoteName: string;
        defaultBranch: string | null;
        changeRequest: null;
        localRevision: {
            sha: string | null;
            changeId: null;
            uploadedAs: null;
        };
    } | {
        identity: {
            provider: string;
            instance: string;
        };
        project: GerritProject;
        branch: string;
        resolvedRemoteName: string;
        defaultBranch: string | null;
        changeRequest: null;
        localRevision: {
            sha: string | null;
            changeId: string;
            uploadedAs: null;
        };
    } | ({
        identity: {
            provider: string;
            instance: string;
        };
        project: GerritProject;
        branch: string;
        resolvedRemoteName: string;
        defaultBranch: string | null;
    } & {
        changeRequest: GerritChange;
        ci: null;
        canMerge: boolean;
        localRevision: {
            sha: string | null;
            changeId: string;
            uploadedAs: number | null;
        };
        stack?: Stack;
    })>;
    listChangeRequests(directory: string, options?: {
        page?: number | undefined;
        remote?: string | undefined;
        state?: string | undefined;
        people?: string | undefined;
        query?: string | undefined;
        labels?: string[] | undefined;
    }): Promise<{
        items: GerritChange[];
        page: number;
        hasMore: boolean;
    }>;
    changeRequestContext(directory: string, number: number, options?: ReadOptions & {
        includeDiff?: boolean | undefined;
        includeTimeline?: boolean | undefined;
    }): Promise<GerritChangeContext | {
        identity: GerritIdentity;
        project: GerritProject;
        changeRequest: GerritChange;
        issueComments: GerritComment[];
        reviewComments: GerritComment[];
        files: Array<GerritFile & {
            patch?: string;
        }>;
        diff: string;
        ci: null;
        voteLabels: GerritVoteLabel[];
        submitRequirements: GerritSubmitRequirement[];
        revisions: GerritRevision[];
        reviewerStates?: GerritReviewerState[];
        stack?: Stack;
        commits: {
            sha: import("zod").JSONType;
            headline: string;
            authorName: Input;
            committedAt: string | null;
            url: string;
        }[];
        commitsComplete: boolean;
        reviewers: import("./contracts.js").GerritUser[];
    }>;
    projectUpstream(directory: string, remote?: string): Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        isFork: boolean;
        upstream: null;
    }>;
    projectBranches(directory: string, selector?: ProjectSelector, remote?: string): Promise<string[]>;
    listReviewerCandidates(directory: string, selector?: ProjectSelector, remote?: string): Promise<{
        id: string;
        login: string;
        avatarUrl?: string;
    }[]>;
    changeRequestPatch(directory: string, number: number, { project, remote, revision, linked }?: ReadOptions): Promise<{
        patch: string;
        meta: {
            owner: string;
            repo: string;
            number: number;
        };
    }>;
    changeRequestFileContents(directory: string, number: number, { project, remote, path, previousPath, status, revision, binary, linked }: ReadOptions & {
        path: string;
        previousPath?: string | undefined;
        status?: string | undefined;
        binary?: boolean | undefined;
    }): Promise<{
        original: string;
        modified: string;
    }>;
    liveSummaries({ refs }: {
        refs?: Array<{
            owner: string;
            repo: string;
            number: number;
        }> | undefined;
    }): Promise<{
        summaries: import("./contracts.js").GerritLiveSummary[];
        issueSummaries: never[];
    }>;
    findChangeRequest(directory: string, number: number, selector: ProjectSelector | null | undefined, remote?: string): Promise<{
        project: GerritProject;
        raw: {
            [key: string]: import("zod").JSONType;
        };
        request: GerritChange;
    }>;
    resolveChangeRequestMutation(context: Pick<ProviderReadContext, 'directory' | 'repositoryId' | 'bindingRevision' | 'primaryRemote'>, expected: BindingMutationTarget & {
        number: number;
    }): Promise<{
        providerTarget: {
            project: string;
            number: number;
        };
        target: SourceControlMutationTarget;
    }>;
    submit({ providerTarget, expectedTarget }: MutationCall): Promise<{
        merged: boolean;
    }>;
    ready({ providerTarget }: Pick<MutationCall, 'providerTarget'>): Promise<{
        ready: boolean;
    }>;
    draft({ providerTarget }: Pick<MutationCall, 'providerTarget'>): Promise<{
        draft: boolean;
    }>;
    setState({ providerTarget, state }: Pick<MutationCall, 'providerTarget'> & {
        state: 'open' | 'closed';
    }): Promise<{
        state: "closed" | "open";
    }>;
    reconcileChangeRequestMutation(providerTarget: ProviderTarget, kind: string): Promise<{
        state: string;
        result: {
            failureStatus: number;
            failureCode: string;
        };
    } | {
        state: string;
        result: {
            merged: boolean;
            ready?: undefined;
            draft?: undefined;
        };
    } | {
        state: string;
        result: {
            merged?: undefined;
            ready: boolean;
            draft?: undefined;
        };
    } | {
        state: string;
        result: {
            merged?: undefined;
            ready?: undefined;
            draft: boolean;
        };
    } | {
        result?: undefined;
        state: string;
    }>;
    reconcileStateMutation(providerTarget: ProviderTarget, state: 'open' | 'closed'): Promise<{
        state: string;
        result: {
            failureStatus: number;
            failureCode: string;
        };
    } | {
        state: string;
        result: {
            state: "closed" | "open";
        };
    } | {
        result?: undefined;
        state: string;
    }>;
    setReviewers({ providerTarget, reviewers }: Pick<MutationCall, 'providerTarget'> & {
        reviewers: string[];
    }): Promise<{}>;
    reconcileReviewers(providerTarget: ProviderTarget, names: string[]): Promise<{
        state: string;
        result?: {};
    } | {
        state: string;
        result: {};
    }>;
    reviewState(directory: string, number: number, project?: ProjectSelector, remote?: string): Promise<{
        connected: boolean;
        viewerIsAuthor: boolean;
        headSha: import("zod").JSONType;
        draft: {
            id: string;
            body: string;
            comments: {
                path: string;
                side: "new" | "old";
                line: number | null;
                startLine: number | null;
                id: import("zod").JSONType;
                body: import("zod").JSONType;
                author: {
                    login: string;
                    avatarUrl: string | undefined;
                } | null;
            }[];
        } | null;
        threads: ChangeRequestThreadSummary[];
        truncated: boolean;
    }>;
    replyToThread({ providerTarget, threadId, body, expectedTarget }: MutationCall & {
        threadId: string;
        body: string;
    }): Promise<{}>;
    addReviewComment({ providerTarget, position, body, expectedTarget }: MutationCall & {
        position: ReturnType<typeof reviewCommentPosition>;
        body: string;
    }): Promise<{}>;
    updateReviewComment({ providerTarget, commentId, body }: Pick<MutationCall, 'providerTarget'> & {
        commentId: string;
        body: string;
    }): Promise<{}>;
    deleteReviewComment({ providerTarget, commentId }: Pick<MutationCall, 'providerTarget'> & {
        commentId: string;
    }): Promise<{}>;
    discardReview({ providerTarget }: Pick<MutationCall, 'providerTarget'>): Promise<{}>;
    comment({ providerTarget, body }: Pick<MutationCall, 'providerTarget'> & {
        body: string;
    }): Promise<{}>;
    vote({ providerTarget, votes, body, expectedTarget }: MutationCall & {
        votes: Record<string, number>;
        body?: string | undefined;
    }): Promise<{
        commented: boolean;
    }>;
};
export {};
