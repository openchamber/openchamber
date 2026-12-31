import { mapChangeRequest, mapComment, mapFile, mapProject, mapReviewComment } from './mappers.js';
import { readReferencesAcrossRequest } from './reference-search.js';
import { fetchPullStack } from './pull-stack.js';
import type { ContextReviewFields } from './review-summaries.js';
import type { Octokit } from '@octokit/rest';
import type { ProviderImplementation, ProviderSession } from '../source-control/provider-contract.js';
import type { ContributorProvenanceRead } from '../git/contributor-provenance-storage.js';
import type { AcrossContext, DiscoveryRepository, GitHubEnvelope } from './contracts.js';
import type { CI } from './mappers.js';
type ResourceMethods = ProviderImplementation['resources'];
type ResourceInput<Key extends keyof ResourceMethods> = Parameters<NonNullable<ResourceMethods[Key]>>[0];
type Identity = Pick<ReturnType<typeof mapProject>, 'provider' | 'instance'>;
export interface GitHubResourceModules {
    octokit: typeof import('./octokit.js');
    summaries: typeof import('./pr-summaries.js');
    rateLimit: typeof import('./rate-limit.js');
    patch: typeof import('./change-request-patch.js');
    prStatus: typeof import('./pr-status.js');
    checks: typeof import('./checks-summary.js');
    repo: typeof import('./repo/index.js');
    forks: typeof import('./repo/fork-detection.js');
    git: typeof import('../git/index.js');
}
export interface GitHubResourceOptions {
    load: () => Promise<GitHubResourceModules>;
    accountOf: (session: ProviderSession) => {
        octokit: Octokit;
        user: {
            login?: string;
        } | null;
    };
    resolveRepo: typeof import('./repo/index.js').resolveGitHubRepoFromDirectory;
    resolveNetwork: typeof import('./repo/fork-detection.js').resolveRepoNetwork;
    resolvePrStatus: typeof import('./pr-status.js').resolveGitHubPrStatus;
    readContributorProvenance?: ((directory: string) => Promise<ContributorProvenanceRead>) | undefined;
    invalidateAccount: (identity: GitHubEnvelope['data'], persisted: boolean) => Promise<boolean>;
}
export interface ContextScope {
    accountId: string;
    credentialRevision: number | null;
    repositoryId: string | undefined;
    bindingRevision: number | undefined;
    primaryRemote: string;
    number: number | undefined;
}
export interface PullContext extends ContextReviewFields {
    identity: Identity;
    fetchedAt: number;
    project: ReturnType<typeof mapProject>;
    changeRequest: ReturnType<typeof mapChangeRequest>;
    issueComments: ReturnType<typeof mapComment>[];
    reviewComments: ReturnType<typeof mapReviewComment>[];
    files: ReturnType<typeof mapFile>[];
    ci: CI | null;
    diff?: string;
    stack?: Awaited<ReturnType<typeof fetchPullStack>>;
}
export interface PageResult<Item> {
    items: Item[];
    page: number;
    hasMore: boolean;
    incompleteProjectIds?: string[];
}
type FolderStatus = 'invalid-context' | 'no-repo' | 'disconnected' | 'error';
export declare const responseError: <Body extends {
    error: unknown;
}>(status: number, body: Body) => Error & {
    sourceControlResponse: {
        status: number;
        body: Body;
    };
};
export declare const gitHubRefusalMessage: (error: GitHubEnvelope['data']) => NonNullable<ReturnType<typeof import('./mutation-errors.js').failureFields>>['message'];
export declare function createGitHubResources({ load, accountOf, resolveRepo, resolveNetwork, resolvePrStatus, readContributorProvenance, invalidateAccount, }: GitHubResourceOptions): Readonly<{
    invalidateContexts: (scope: Partial<ContextScope>) => void;
    changeRequestStatus: ({ session, directory, branch, remote, force }: ResourceInput<'changeRequestStatus'>) => Promise<{
        identity: {
            provider: string;
            instance: string;
        };
        project: null;
        branch: string;
        changeRequest: null;
        ci: null;
        canMerge: boolean;
        defaultBranch: null;
        resolvedRemoteName: null;
    } | {
        identity: {
            provider: string;
            instance: string;
        };
        project: import("./mappers.js").Project;
        branch: string;
        changeRequest: null;
        ci: null;
        canMerge: boolean;
        defaultBranch: string | null;
        resolvedRemoteName: string | null;
    } | {
        identity: {
            provider: string;
            instance: string;
        };
        project: import("./mappers.js").Project;
        branch: string;
        defaultBranch: string | null;
        resolvedRemoteName: string | null;
        changeRequest: import("./mappers.js").ChangeRequest;
        ci: CI | null;
        canMerge: boolean;
    }>;
    listChangeRequests: ({ session, directory, page, query, labels, state, people, remote }: ResourceInput<'listChangeRequests'>) => Promise<PageResult<import("./mappers.js").ChangeRequest | undefined>>;
    changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeReferences }: ResourceInput<'changeRequestContext'>) => Promise<PullContext | {
        identity: Identity;
        project: null;
        changeRequest: null;
        issueComments: never[];
        reviewComments: never[];
        files: never[];
    }>;
    listIssues: ({ session, directory, page, query, labels, remote }: ResourceInput<'listIssues'>) => Promise<PageResult<import("./mappers.js").IssueDTO | undefined>>;
    getIssue: ({ session, context, directory, number, project, remote, includeReferences }: ResourceInput<'getIssue'>) => Promise<import("./mappers.js").IssueDTO | null>;
    issueComments: ({ session, context, directory, number, project, remote }: ResourceInput<'issueComments'>) => Promise<import("./mappers.js").CommentDTO[]>;
    projectUpstream: ({ session, directory, remote }: ResourceInput<'projectUpstream'>) => Promise<{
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
        upstream: import("./mappers.js").Project;
    }>;
    projectBranches: ({ session, directory, project, remote }: ResourceInput<'projectBranches'>) => Promise<any[]>;
    listLabels: ({ session, directory, project, remote }: ResourceInput<'listLabels'>) => Promise<({
        name: any;
        color: any;
    } | {
        color?: undefined;
        name: any;
    })[]>;
    listReviewerCandidates: ({ session, directory, project, remote, role }: ResourceInput<'listReviewerCandidates'>) => Promise<({
        id: any;
        login: any;
        avatarUrl: any;
    } | {
        avatarUrl?: undefined;
        id: any;
        login: any;
    })[]>;
    references: ({ session, context, directory, remote, kind, state, people, query, labels, cursor }: ResourceInput<'references'> & {
        labels?: string[];
    }) => Promise<{
        connected: boolean;
        repo: null;
        items: never[];
        cursor: null;
        hasMore: boolean;
        total: number;
    } | {
        items: import("./contracts.js").Reference[];
        cursor: string | null;
        hasMore: boolean;
        total: number;
        connected: boolean;
        repo: {
            owner: string;
            repo: string;
            url: string;
        };
    } | {
        connected: boolean;
    }>;
    referencesAcross: ({ body, validateReadContext, resolveSession }: {
        body: Parameters<typeof readReferencesAcrossRequest>[0];
        validateReadContext: (context: AcrossContext) => Promise<AcrossContext | null>;
        resolveSession: (context: AcrossContext) => Promise<ProviderSession>;
    }) => Promise<{
        items: (import("./contracts.js").Reference & {
            directory: string;
        })[];
        total: number;
        hasMore: boolean;
        cursor: string | null;
        repositories: ({
            directory: string;
            status: string;
            repo: DiscoveryRepository;
        } | {
            repo?: undefined;
            directory: string;
            status: FolderStatus;
        } | undefined)[];
    }>;
    referenceDetail: ({ session, context, directory, remote, project, number, host, kind, includeReferences }: ResourceInput<'referenceDetail'>) => Promise<{
        connected: boolean;
    } | {
        connected: boolean;
        detail?: undefined;
    } | {
        connected: boolean;
        detail: any;
    }>;
    reviewState: ({ session, directory, remote, project, number }: ResourceInput<'reviewState'>) => Promise<{
        connected: boolean;
        viewerIsAuthor: boolean;
        headSha: string;
        draft: {
            id: string;
            body: string;
            comments: {
                id: string;
                path: string;
                side: "new" | "old";
                line: number | null;
                startLine: number | null;
                body: string;
                author: {
                    login: string;
                    avatarUrl: string | undefined;
                } | null;
            }[];
        } | null;
        threads: {
            id: string;
            path: string;
            side: "new" | "old";
            line: number | null;
            startLine: number | null;
            resolved: boolean;
            outdated: boolean;
            canReply: boolean;
            canResolve: boolean;
            comments: {
                id: string;
                body: string;
                createdAt: string;
                url: string;
                author: {
                    login: string;
                    avatarUrl: string | undefined;
                } | null;
            }[];
        }[];
        truncated: boolean;
    } | {
        connected: boolean;
    }>;
    referenceStatuses: ({ context, directory, remote, pulls }: ResourceInput<'referenceStatuses'>) => Promise<{
        connected: boolean;
    } | {
        connected: boolean;
        statuses?: undefined;
    } | {
        connected: boolean;
        statuses: {
            owner: string;
            repo: string;
            number: number;
            checks: import("./checks-summary.js").ChecksSummary | null;
            mergeable: boolean | null;
            mergeableState: string | null;
        }[];
    }>;
    readChangeRequestHead: ({ session, directory, remote, number }: ResourceInput<'readChangeRequestHead'>) => Promise<{
        project: {
            id: string;
            owner: string;
            name: string;
        };
        headSha: any;
        headBranch: any;
        headOwner: any;
    }>;
    resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: ResourceInput<'resolveChangeRequestSource'>) => Promise<Readonly<{
        context: import("../source-control/provider-contract.js").ProviderReadContext;
        sourceProject: {
            id: string;
            owner: any;
            name: any;
        };
        targetProject: {
            id: string;
            owner: string;
            name: string;
        };
        classification: "contributor-fork" | "same-repository";
        headSha: string;
        headRef: `refs/heads/${any}`;
        endpoint: any;
        requestedRemoteName: string;
    }>>;
}>;
export {};
