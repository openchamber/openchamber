import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { GitHubResourceOptions } from './resources.js';
import type { AccountEvents, ConnectedAccount, ProviderDescriptor, ProviderImplementation, ProviderSession } from '../source-control/provider-contract.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { GitHubEnvelope } from './contracts.js';
import type { PullSummaryRef, SummaryRef } from './pr-summaries.js';
import type { readGitHubChangeRequestPatch, readGitHubChangeRequestFile } from './change-request-patch.js';
export interface GitHubProviderOptions {
    descriptor?: ProviderDescriptor;
    authStore?: ReturnType<typeof createSourceControlAuthStore>;
    events?: Pick<AccountEvents, 'connected' | 'removed'> & {
        invalidated(identity: {
            provider: string;
            instance: unknown;
            accountId: unknown;
        }): Promise<void>;
    };
    fetch?: typeof fetch | undefined;
    timeoutMs?: number | undefined;
    modules?: GitHubResourceOptions['load'];
    resolveGitHubRepoFromDirectory?: GitHubResourceOptions['resolveRepo'];
    resolveRepoNetwork?: GitHubResourceOptions['resolveNetwork'];
    resolveGitHubPrStatus?: GitHubResourceOptions['resolvePrStatus'];
    readContributorProvenance?: GitHubResourceOptions['readContributorProvenance'];
}
interface InvalidationFields {
    instance?: unknown;
    accountId?: unknown;
}
declare const classifyFailure: (error: GitHubEnvelope['data']) => "invalid-token" | "provider-error" | "temporarily-unavailable";
export declare function createProvider({ descriptor, authStore, events, fetch: fetchImpl, timeoutMs, modules, resolveGitHubRepoFromDirectory, resolveRepoNetwork, resolveGitHubPrStatus, readContributorProvenance, }: GitHubProviderOptions): Readonly<{
    descriptor: ProviderDescriptor;
    classifyFailure: typeof classifyFailure;
    auth: Readonly<{
        capabilities: ({ instance }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: {
                    available: boolean;
                    reason: string;
                } | {
                    reason?: undefined;
                    available: boolean;
                };
                pat: {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
                cli: {
                    available: boolean;
                };
            };
        }>;
        status: (args_0: {
            instance: string;
        }) => Promise<import("./accounts.js").GitHubAccountStatus>;
        accounts: (args_0: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number | undefined;
            providerUserId: string | undefined;
            providerUserStatus: string;
            user: import("./mappers.js").User;
            scope: string | undefined;
            current: boolean;
            source: string;
            status: string;
            usable: boolean;
        }[]>;
        startDeviceFlow: ({ instance }: {
            instance: string;
        }) => Promise<{
            flow: {
                deviceCode: string;
                clientId: string;
                expiresIn: number;
            };
            result: import("./accounts.js").DeviceGrantResult;
        }>;
        completeDeviceFlow: (args_0: {
            instance: string;
        } & {
            deviceCode: string;
            clientId: string;
        }, args_1: {
            consume(): void;
        }) => Promise<{
            pending: boolean;
            body: {
                connected: boolean;
                status: string | number | true | import("../source-control/auth-storage.js").AuthJson[] | {
                    [key: string]: import("../source-control/auth-storage.js").AuthJson;
                };
                error: string | number | true | import("../source-control/auth-storage.js").AuthJson[] | {
                    [key: string]: import("../source-control/auth-storage.js").AuthJson;
                };
                user?: undefined;
                scope?: undefined;
            };
        } | {
            pending: boolean;
            body: {
                status?: undefined;
                error?: undefined;
                connected: boolean;
                user: import("./mappers.js").User;
                scope: string;
            };
        }>;
        connectToken: (args_0: {
            instance: string;
        } & {
            token: string;
        }) => Promise<{
            connected: boolean;
            user: import("./mappers.js").User;
        }>;
        activate: (args_0: {
            instance: string;
        } & {
            accountId: string;
        }) => Promise<import("./accounts.js").GitHubAccountStatus>;
        setCliDisabled: (args_0: {
            instance: string;
        } & {
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        remove: (args_0: {
            instance: string;
        } & {
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance, accountId, orCurrent }: {
            instance: string;
            accountId?: string;
            orCurrent?: boolean;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance, accountId, persisted }: InvalidationFields & {
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        listConnectedAccounts: () => Promise<ConnectedAccount[]>;
        ownsHost: ({ host, knownInstances }: {
            host: string;
            knownInstances: string[];
        }) => string | null;
    }>;
    transport: Readonly<{
        readCredential: ({ instance, credentialId, credentialRevision }: {
            instance: string;
            credentialId: string;
            credentialRevision?: number;
        }) => Promise<{
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            status: "invalid" | "valid";
            source: "cli" | "oauth" | "pat";
            user: any;
            secret: string;
        } | null>;
    }>;
    resources: Readonly<{
        changeRequestStatus: ({ session, directory, branch, remote, force }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            branch: string;
            force: boolean;
        }) => Promise<{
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
            ci: import("./mappers.js").CI | null;
            canMerge: boolean;
        }>;
        listChangeRequests: ({ session, directory, page, query, labels, state, people, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            page: number;
            query?: string | undefined;
            state: string;
            people: string;
            labels?: string[];
        }) => Promise<import("./resources.js").PageResult<import("./mappers.js").ChangeRequest | undefined>>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeReferences }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            number: number;
            project?: {
                owner: string;
                name: string;
            } | undefined;
            includeDiff: boolean;
            includeCIDetails: boolean;
            includeTimeline: boolean;
            includeReferences?: boolean;
            revision?: string;
        }) => Promise<import("./resources.js").PullContext | {
            identity: {
                provider: string;
                instance: string;
            };
            project: null;
            changeRequest: null;
            issueComments: never[];
            reviewComments: never[];
            files: never[];
        }>;
        listIssues: ({ session, directory, page, query, labels, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            page: number;
            query?: string | undefined;
            state: string;
            people: string;
            labels?: string[];
        }) => Promise<import("./resources.js").PageResult<import("./mappers.js").IssueDTO | undefined>>;
        getIssue: ({ session, context, directory, number, project, remote, includeReferences }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            number: number;
            project?: {
                owner: string;
                name: string;
            } | undefined;
            includeReferences?: boolean;
        }) => Promise<import("./mappers.js").IssueDTO | null>;
        issueComments: ({ session, context, directory, number, project, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            number: number;
            project?: {
                owner: string;
                name: string;
            } | undefined;
        }) => Promise<import("./mappers.js").CommentDTO[]>;
        projectUpstream: ({ session, directory, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        }) => Promise<{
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
        projectBranches: ({ session, directory, project, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                owner: string;
                name: string;
            };
        }) => Promise<any[]>;
        listLabels: ({ session, directory, project, remote }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                owner: string;
                name: string;
            };
        }) => Promise<({
            name: any;
            color: any;
        } | {
            color?: undefined;
            name: any;
        })[]>;
        listReviewerCandidates: ({ session, directory, project, remote, role }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                owner: string;
                name: string;
            };
            role?: 'assignee' | 'reviewer';
        }) => Promise<({
            id: any;
            login: any;
            avatarUrl: any;
        } | {
            avatarUrl?: undefined;
            id: any;
            login: any;
        })[]>;
        references: ({ session, context, directory, remote, kind, state, people, query, labels, cursor }: ({
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            kind: 'issue' | 'pull' | 'discussion';
            state: string;
            people: string;
            query: string;
            cursor: string | null;
        }) & {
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
        referencesAcross: ({ body, validateReadContext }: Pick<Parameters<({ body, validateReadContext, resolveSession }: {
            body: Parameters<typeof import("./reference-search.js").readReferencesAcrossRequest>[0];
            validateReadContext: (context: import("./contracts.js").AcrossContext) => Promise<import("./contracts.js").AcrossContext | null>;
            resolveSession: (context: import("./contracts.js").AcrossContext) => Promise<ProviderSession>;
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
                repo: import("./contracts.js").DiscoveryRepository;
            } | {
                repo?: undefined;
                directory: string;
                status: "disconnected" | "error" | "invalid-context" | "no-repo";
            } | undefined)[];
        }>>[0], 'body' | 'validateReadContext'>) => Promise<{
            items: (import("./contracts.js").Reference & {
                directory: string;
            })[];
            total: number;
            hasMore: boolean;
            cursor: string | null;
            repositories: ({
                directory: string;
                status: string;
                repo: import("./contracts.js").DiscoveryRepository;
            } | {
                repo?: undefined;
                directory: string;
                status: "disconnected" | "error" | "invalid-context" | "no-repo";
            } | undefined)[];
        }>;
        referenceDetail: ({ session, context, directory, remote, project, number, host, kind, includeReferences }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                owner: string;
                name: string;
            };
            number: number;
            host: string;
            kind: 'item' | 'discussion';
            includeReferences?: boolean;
        }) => Promise<{
            connected: boolean;
        } | {
            connected: boolean;
            detail?: undefined;
        } | {
            connected: boolean;
            detail: any;
        }>;
        reviewState: ({ session, directory, remote, project, number }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                owner: string;
                name: string;
            };
            number: number;
        }) => Promise<{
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
        referenceStatuses: ({ context, directory, remote, pulls }: Omit<{
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        }, "session"> & {
            pulls: string;
        }) => Promise<{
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
        readUpload: ({ session, context, directory, project, remote, secret, range, signal }: Parameters<NonNullable<ProviderImplementation['resources']['readUpload']>>[0]) => Promise<Response>;
        readChangeRequestHead: ({ session, directory, remote, number }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            number: number;
        }) => Promise<{
            project: {
                id: string;
                owner: string;
                name: string;
            };
            headSha: any;
            headBranch: any;
            headOwner: any;
        }>;
        resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: {
            session: ProviderSession;
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            directory: string;
            remote: string;
        } & {
            project: {
                id: string;
                owner: string;
                name: string;
            };
            number: number;
            expectedHeadSha: string;
            requestedRemoteName: string;
        }) => Promise<Readonly<{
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
        liveSummaries: ({ session, refs, issueRefs, discussionRefs, details }: {
            session: ProviderSession;
            refs?: PullSummaryRef[];
            issueRefs?: SummaryRef[];
            discussionRefs?: SummaryRef[];
            details?: boolean;
        }) => Promise<{
            summaries: import("./pr-summaries.js").PullSummary[];
            issueSummaries: {
                owner: string;
                repo: string;
                number: number;
                title: string;
                state: string;
            }[];
            discussionSummaries: {
                owner: string;
                repo: string;
                number: number;
                title: string;
                state: string;
                answered: boolean | null;
            }[];
        } | {
            status: string;
        }>;
        readChangeRequestPatch: (input: Parameters<typeof readGitHubChangeRequestPatch>[0]) => Promise<{
            patch: unknown;
            meta: {
                owner: string;
                repo: string;
                number: number;
            };
        }>;
        readChangeRequestFile: (input: Parameters<typeof readGitHubChangeRequestFile>[0]) => Promise<{
            original: string;
            modified: string;
        }>;
    }>;
    mutations: Readonly<{
        routes: readonly string[];
        prepare: ({ route, input, context, actor, credential }: import("./mutations.js").MutationPreparation) => {
            kind: string;
            input: import("./mutations.js").GitHubMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        };
        resolveTarget: ({ session, context, kind, input, replayOf }: import("./mutations.js").MutationResolution) => Promise<import("./mutations.js").MutationStep['resolved']>;
        perform: ({ session, kind, input, resolved }: import("./mutations.js").MutationStep) => Promise<import("../source-control/mutation-storage.js").MutationResult>;
        reconcile: ({ session, kind, input, resolved }: import("./mutations.js").MutationStep) => Promise<import("../source-control/mutation-storage.js").MutationCompletion>;
        afterSuccess: ({ session, target }: {
            session: ProviderSession;
            target: SourceControlMutationTarget;
        }) => Promise<void>;
        classifyError: (cause: unknown) => "failed" | "outcome-unknown";
        presentError: (cause: unknown) => {
            status: number;
            body: import("./mutations.js").GitHubMutationErrorBody;
        };
    }>;
}>;
export {};
