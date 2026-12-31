import type { SourceControlReviewSummary } from '@openchamber/sdk';
import { classifyNotAppliedMutationError } from '../source-control/mutation-classification.js';
import { classifyGiteaFailure, createGiteaClient } from './client.js';
import { createGiteaResourceService } from './resources.js';
import { isForgejoVersion } from './verify.js';
import type { PatAccountAuthOptions } from '../source-control/pat-account-auth.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { ProviderDescriptor, ProviderMutationContext, ProviderReadContext, ProviderSession, ReadContextRequest } from '../source-control/provider-contract.js';
import type { SourceControlJson } from '@openchamber/sdk';
import type { MutationRecord } from '../source-control/mutation-storage.js';
import type { StandardMutationInput } from '../source-control/standard-mutations.js';
import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { BindingMutationTarget } from '../source-control/binding-service-contracts.js';
import type { GiteaFetch } from './client.js';
import type { GiteaResourceOptions } from './resources.js';
import type { GtCliOptions } from './gt-cli.js';
type Service = ReturnType<typeof createGiteaResourceService>;
type AuthStore = ReturnType<typeof createSourceControlAuthStore>;
type Store = PatAccountAuthOptions['store'];
type FamilyServices = {
    events: PatAccountAuthOptions['events'];
    fetch?: GiteaFetch | undefined;
    timeoutMs?: number;
    createClient?: typeof createGiteaClient;
    createResourceService?: typeof createGiteaResourceService;
    resolveRepos?: GiteaResourceOptions['resolveRepos'];
} & ({
    authStore: AuthStore;
    store?: undefined;
} | {
    authStore?: AuthStore;
    store: Store;
});
export type GiteaProviderOptions = FamilyServices & {
    descriptor?: ProviderDescriptor;
    execFile?: GtCliOptions['execFile'];
    readFile?: GtCliOptions['readFile'];
    cliTimeoutMs?: GtCliOptions['timeoutMs'];
};
export type GiteaFamilyProviderOptions = FamilyServices & {
    descriptor: ProviderDescriptor;
    edition: typeof GITEA_EDITIONS[keyof typeof GITEA_EDITIONS];
    cli?: PatAccountAuthOptions['cli'];
};
type Existing = Awaited<ReturnType<Service['resolveChangeRequestMutation']>>;
type Create = Awaited<ReturnType<Service['resolveCreateMutation']>>;
type NumberedTarget = SourceControlMutationTarget & {
    number: number;
};
type ResolveInput = {
    session: ProviderSession;
    input: StandardMutationInput;
} & ({
    context: ProviderMutationContext;
    kind: 'change-request-create';
    replayOf?: MutationRecord;
} | {
    context: ProviderMutationContext & {
        target: BindingMutationTarget & {
            number: number;
        };
    };
    kind: string;
    replayOf?: Omit<MutationRecord, 'target'> & {
        target: NumberedTarget;
    };
});
type ReadInput = {
    session: ProviderSession;
    directory: string;
    remote?: Parameters<Service['changeRequestStatus']>[2];
};
type NumberedRead = ReadInput & {
    number: number;
    project?: Parameters<Service['reviewState']>[2];
};
type LinkedRead = {
    context?: Pick<ProviderReadContext, 'linked'>;
};
type PatchRead = ReadInput & {
    number: number;
    sourceRepo?: {
        owner: string;
        repo: string;
    } | null | undefined;
    linked?: boolean;
};
type ExistingStep<Fields extends StandardMutationInput = StandardMutationInput> = {
    input: Fields;
    resolved: Existing;
};
type Body = StandardMutationInput & {
    body: string;
};
type Title = StandardMutationInput & {
    title: string;
};
type CommentId = StandardMutationInput & {
    commentId: string;
};
type Names = StandardMutationInput & {
    names: string[];
};
type State = StandardMutationInput & {
    state: string;
};
type WithBase = StandardMutationInput & {
    base: string;
};
type WithExpectedHead = StandardMutationInput & {
    expectedHeadSha: string;
};
type Steps = {
    '/pr/create': {
        input: Title & {
            draft: boolean;
        };
        resolved: Create & {
            target: SourceControlMutationTarget & {
                head: string;
                base: string;
            };
        };
    };
    '/pr/update': ExistingStep<Title>;
    '/pr/merge': ExistingStep<StandardMutationInput & {
        method: string;
    }>;
    '/pr/ready': ExistingStep;
    '/pr/draft': ExistingStep;
    '/pr/review': ExistingStep<StandardMutationInput & Pick<Parameters<Service['reviewChangeRequest']>[0], 'verdict'>>;
    '/pr/review/comment': ExistingStep<Body & Pick<Parameters<Service['addReviewComment']>[0], 'position'>>;
    '/pr/review/comment/update': ExistingStep<CommentId & Body>;
    '/pr/review/comment/delete': ExistingStep<CommentId>;
    '/pr/review/discard': ExistingStep;
    '/pr/review/dismiss': ExistingStep<StandardMutationInput & {
        reviewId: string;
        dismissed: boolean;
    }>;
    '/pr/comment': ExistingStep<Body>;
    '/issues/comment': ExistingStep<Body>;
    '/issues/update': ExistingStep<Title>;
    '/pr/comment/update': ExistingStep<CommentId & Body>;
    '/issues/comment/update': ExistingStep<CommentId & Body>;
    '/pr/comment/delete': ExistingStep<CommentId>;
    '/issues/comment/delete': ExistingStep<CommentId>;
    '/pr/state': ExistingStep<State>;
    '/issues/state': ExistingStep<State>;
    '/pr/labels': ExistingStep<Names>;
    '/issues/labels': ExistingStep<Names>;
    '/pr/reviewers': ExistingStep<Names>;
    '/pr/base': ExistingStep<WithBase>;
    '/pr/update-branch': ExistingStep<WithExpectedHead>;
    '/issues/assignees': ExistingStep<Names>;
};
type Route = keyof Steps;
type MutationCall<K extends Route> = {
    session: ProviderSession;
    route: K;
    kind: string;
} & Steps[K];
export declare const GITEA_EDITIONS: Readonly<{
    gitea: Readonly<{
        id: "gitea";
        label: "Gitea";
        minimum: "1.21";
        serves: (version: Parameters<typeof isForgejoVersion>[0]) => boolean;
    }>;
    forgejo: Readonly<{
        id: "forgejo";
        label: "Forgejo";
        minimum: "7.0";
        serves: typeof isForgejoVersion;
    }>;
}>;
export declare function createGiteaFamilyProvider(build: GiteaFamilyProviderOptions): Readonly<{
    descriptor: ProviderDescriptor;
    classifyFailure: typeof classifyGiteaFailure;
    auth: Readonly<{
        setCliDisabled: ({ instance: origin, disabled }: {
            instance: string;
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("../source-control/auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("../source-control/auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("../source-control/origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    } | {
        setCliDisabled?: undefined;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("../source-control/auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("../source-control/auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("../source-control/origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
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
            source: "oauth" | "pat";
            user: import("../source-control/auth-storage.js").AuthUser;
            secret: string | undefined;
        } | null>;
    }>;
    resources: Readonly<{
        changeRequestStatus: ({ session, directory, branch, remote }: ReadInput & {
            branch: string;
        }) => Promise<{
            identity: {
                provider: string;
                instance: string;
            };
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
        listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listChangeRequests']>[1]>) => Promise<{
            items: import("./mappers.js").GiteaPull[];
            page: number;
            hasMore: boolean;
        }>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeTimeline, includeReferences }: NumberedRead & LinkedRead & NonNullable<Parameters<Service['changeRequestContext']>[2]> & {
            includeCIDetails?: boolean;
        }) => Promise<{
            branchWriteAccess?: boolean;
            reviewers: import("./mappers.js").GiteaUser[];
            verdicts: import("./mappers.js").GiteaVerdict[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
        reviewState: ({ session, directory, project, number, remote }: NumberedRead) => Promise<{
            connected: boolean;
            viewerIsAuthor: boolean;
            headSha: import("../shared/json-values.js").JsonValue | undefined;
            draft: {
                id: string;
                body: string;
                comments: {
                    path: import("../shared/json-values.js").JsonValue | undefined;
                    side: string;
                    line: import("../shared/json-values.js").JsonValue | undefined;
                    startLine: null;
                    id: string;
                    body: import("../shared/json-values.js").JsonValue | undefined;
                    author: {
                        login: string;
                        avatarUrl: string | undefined;
                    } | null;
                }[];
            } | null;
            threads: {
                path: import("../shared/json-values.js").JsonValue | undefined;
                side: string;
                line: import("../shared/json-values.js").JsonValue | undefined;
                startLine: null;
                id: string;
                resolved: boolean;
                canReply: boolean;
                canResolve: boolean;
                comments: {
                    id: string;
                    body: import("../shared/json-values.js").JsonValue | undefined;
                    createdAt: import("../shared/json-values.js").JsonValue | undefined;
                    url: import("../shared/json-values.js").JsonValue | undefined;
                    author: {
                        login: string;
                        avatarUrl: string | undefined;
                    } | null;
                }[];
            }[];
            truncated: boolean;
        }>;
        listIssues: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listIssues']>[1]>) => Promise<{
            items: import("./mappers.js").GiteaIssue[];
            page: number;
            hasMore: boolean;
        }>;
        getIssue: ({ session, context, directory, number, project, remote, includeReferences }: NumberedRead & LinkedRead & {
            includeReferences?: boolean;
        }) => Promise<import("./mappers.js").GiteaIssue | (import("./mappers.js").GiteaIdentity & {
            id: string;
            number: number;
            project: import("./mappers.js").GiteaProject;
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
        issueComments: ({ session, context, directory, number, project, remote }: NumberedRead & LinkedRead) => Promise<import("./mappers.js").GiteaComment[]>;
        projectUpstream: ({ session, directory, remote }: ReadInput) => Promise<{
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
            upstream: import("./mappers.js").GiteaProject;
        }>;
        projectBranches: ({ session, directory, project, remote }: ReadInput & Pick<NumberedRead, 'project'>) => Promise<string[]>;
        listLabels: ({ session, directory, project, remote }: ReadInput & Pick<NumberedRead, 'project'>) => Promise<({
            name: string;
            color: string;
        } | {
            color?: undefined;
            name: string;
        })[]>;
        listReviewerCandidates: ({ session, directory, project, remote, role }: ReadInput & Pick<NumberedRead, 'project'> & {
            role?: 'assignee' | 'reviewer';
        }) => Promise<({
            id: string;
            login: string;
            avatarUrl: string;
        } | {
            avatarUrl?: undefined;
            id: string;
            login: string;
        })[]>;
        readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }: PatchRead) => Promise<{
            patch: string;
            meta: {
                owner: string;
                repo: string;
                number: number;
            };
        }>;
        readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }: PatchRead & Pick<Parameters<Service['changeRequestFileContents']>[2], 'path' | 'previousPath' | 'status' | 'binary'>) => Promise<{
            original: string;
            modified: string;
        }>;
        liveSummaries: ({ session, refs, issueRefs }: {
            session: ProviderSession;
        } & Parameters<Service['liveSummaries']>[0]) => Promise<{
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
        referencesAcross: ({ body, validateReadContext }: {
            body: SourceControlJson;
            validateReadContext(context: ReadContextRequest): Promise<ProviderReadContext | null>;
        }) => Promise<{
            items: never[];
            cursor: null;
            hasMore: boolean;
            total: number;
            repositories: {
                directory: string;
                status: 'no-repo';
            }[];
        } | {
            items: ({
                body: string;
                bodyTruncated: boolean;
                number: number;
                title: string;
                url: string;
                createdAt: string | null;
                updatedAt: string | null;
                author: {
                    login: string;
                    avatarUrl?: string;
                } | null;
                labels: {
                    name: string;
                    color?: string;
                }[];
                commentCount: number;
                sourceRepo: {
                    owner: string;
                    repo: string;
                    source: "origin" | "upstream";
                };
                kind: 'issue';
                state: "completed" | "open";
                directory: string;
            } | {
                body: string;
                bodyTruncated: boolean;
                number: number;
                title: string;
                url: string;
                createdAt: string | null;
                updatedAt: string | null;
                author: {
                    login: string;
                    avatarUrl?: string;
                } | null;
                labels: {
                    name: string;
                    color?: string;
                }[];
                commentCount: number;
                sourceRepo: {
                    owner: string;
                    repo: string;
                    source: "origin" | "upstream";
                };
                kind: 'pull';
                state: string;
                draft: boolean;
                head: string;
                base: string;
                headSha: string;
                headRepo: {
                    owner: string;
                    repo: string;
                    url: string;
                    cloneUrl?: string;
                    sshUrl?: string;
                } | null;
                directory: string;
            })[];
            cursor: string | null;
            hasMore: boolean;
            total: number;
            repositories: ({
                directory: string;
                status: "disconnected" | "error" | "invalid-context" | "no-repo";
                repo?: undefined;
            } | {
                directory: string;
                status: 'included';
                repo: {
                    owner: string;
                    repo: string;
                    url: string;
                };
            })[];
        }>;
        readChangeRequestHead: ({ session, directory, remote, number }: NumberedRead) => Promise<{
            project: {
                id: string;
                owner: string;
                name: string;
            };
            headSha: string;
            headBranch: string;
            headOwner: string;
        }>;
        resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: NumberedRead & {
            context: ProviderReadContext;
            project: SourceControlMutationTarget['project'];
            expectedHeadSha: string;
            requestedRemoteName: string;
        }) => Promise<Readonly<{
            context: ProviderReadContext;
            sourceProject: {
                id: string;
                owner: string;
                name: string;
            };
            targetProject: {
                id: string;
                owner: string;
                name: string;
            };
            classification: "contributor-fork" | "same-repository";
            headSha: string;
            headRef: `refs/heads/${string}`;
            endpoint: string;
            requestedRemoteName: string;
        }>>;
    }>;
    mutations: Readonly<{
        routes: readonly string[];
        prepare: (request: Parameters<({ route, input, context, actor, credential }: {
            route: string;
            input: SourceControlJson;
            context: import("../source-control/binding-service-contracts.js").MutationContextInput;
            actor: import("../source-control/provider-contract.js").AccountIdentity;
            credential: {
                accountId: string;
                credentialRevision: number;
            };
        }) => {
            kind: string;
            input: StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        }>[0]) => {
            kind: string;
            input: StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        };
        classifyError: typeof classifyNotAppliedMutationError;
        resolveTarget: (step: ResolveInput) => Promise<{
            providerTarget: {
                sourceRepoId: number;
                sourceOwner: string;
                repoId: number;
                owner: string;
                name: string;
            };
            target: SourceControlMutationTarget;
        }> | Promise<{
            providerTarget: {
                repoId: number;
                owner: string;
                name: string;
                number: number;
            };
            target: SourceControlMutationTarget;
        }> | {
            providerTarget: {
                repoId: number;
                owner: any;
                name: any;
                number: any;
            };
            target: any;
        };
        perform: <K extends Route>({ session, route, input, resolved }: MutationCall<K>) => Promise<object>;
        reconcile: <K extends Route>({ session, route, input, resolved }: MutationCall<K>) => Promise<{
            state: string;
            result?: object;
        }> | {
            state: string;
            result?: object;
        };
    }>;
}>;
export declare function createProvider({ descriptor, execFile, readFile, cliTimeoutMs, ...services }: GiteaProviderOptions): Readonly<{
    descriptor: ProviderDescriptor;
    classifyFailure: typeof classifyGiteaFailure;
    auth: Readonly<{
        setCliDisabled: ({ instance: origin, disabled }: {
            instance: string;
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("../source-control/auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("../source-control/auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("../source-control/origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    } | {
        setCliDisabled?: undefined;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: (Omit<import("../source-control/auth-storage.js").AuthUser, "avatarUrl" | "email" | "name"> & {
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
            } & {
                username?: string;
            }) & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<import("../source-control/pat-account-auth.js").AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("../source-control/auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof import("../source-control/origin-instance.js").ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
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
            source: "oauth" | "pat";
            user: import("../source-control/auth-storage.js").AuthUser;
            secret: string | undefined;
        } | null>;
    }>;
    resources: Readonly<{
        changeRequestStatus: ({ session, directory, branch, remote }: ReadInput & {
            branch: string;
        }) => Promise<{
            identity: {
                provider: string;
                instance: string;
            };
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
        listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listChangeRequests']>[1]>) => Promise<{
            items: import("./mappers.js").GiteaPull[];
            page: number;
            hasMore: boolean;
        }>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeTimeline, includeReferences }: NumberedRead & LinkedRead & NonNullable<Parameters<Service['changeRequestContext']>[2]> & {
            includeCIDetails?: boolean;
        }) => Promise<{
            branchWriteAccess?: boolean;
            reviewers: import("./mappers.js").GiteaUser[];
            verdicts: import("./mappers.js").GiteaVerdict[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
            project: import("./mappers.js").GiteaProject;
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
        reviewState: ({ session, directory, project, number, remote }: NumberedRead) => Promise<{
            connected: boolean;
            viewerIsAuthor: boolean;
            headSha: import("../shared/json-values.js").JsonValue | undefined;
            draft: {
                id: string;
                body: string;
                comments: {
                    path: import("../shared/json-values.js").JsonValue | undefined;
                    side: string;
                    line: import("../shared/json-values.js").JsonValue | undefined;
                    startLine: null;
                    id: string;
                    body: import("../shared/json-values.js").JsonValue | undefined;
                    author: {
                        login: string;
                        avatarUrl: string | undefined;
                    } | null;
                }[];
            } | null;
            threads: {
                path: import("../shared/json-values.js").JsonValue | undefined;
                side: string;
                line: import("../shared/json-values.js").JsonValue | undefined;
                startLine: null;
                id: string;
                resolved: boolean;
                canReply: boolean;
                canResolve: boolean;
                comments: {
                    id: string;
                    body: import("../shared/json-values.js").JsonValue | undefined;
                    createdAt: import("../shared/json-values.js").JsonValue | undefined;
                    url: import("../shared/json-values.js").JsonValue | undefined;
                    author: {
                        login: string;
                        avatarUrl: string | undefined;
                    } | null;
                }[];
            }[];
            truncated: boolean;
        }>;
        listIssues: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listIssues']>[1]>) => Promise<{
            items: import("./mappers.js").GiteaIssue[];
            page: number;
            hasMore: boolean;
        }>;
        getIssue: ({ session, context, directory, number, project, remote, includeReferences }: NumberedRead & LinkedRead & {
            includeReferences?: boolean;
        }) => Promise<import("./mappers.js").GiteaIssue | (import("./mappers.js").GiteaIdentity & {
            id: string;
            number: number;
            project: import("./mappers.js").GiteaProject;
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
        issueComments: ({ session, context, directory, number, project, remote }: NumberedRead & LinkedRead) => Promise<import("./mappers.js").GiteaComment[]>;
        projectUpstream: ({ session, directory, remote }: ReadInput) => Promise<{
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
            upstream: import("./mappers.js").GiteaProject;
        }>;
        projectBranches: ({ session, directory, project, remote }: ReadInput & Pick<NumberedRead, 'project'>) => Promise<string[]>;
        listLabels: ({ session, directory, project, remote }: ReadInput & Pick<NumberedRead, 'project'>) => Promise<({
            name: string;
            color: string;
        } | {
            color?: undefined;
            name: string;
        })[]>;
        listReviewerCandidates: ({ session, directory, project, remote, role }: ReadInput & Pick<NumberedRead, 'project'> & {
            role?: 'assignee' | 'reviewer';
        }) => Promise<({
            id: string;
            login: string;
            avatarUrl: string;
        } | {
            avatarUrl?: undefined;
            id: string;
            login: string;
        })[]>;
        readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }: PatchRead) => Promise<{
            patch: string;
            meta: {
                owner: string;
                repo: string;
                number: number;
            };
        }>;
        readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }: PatchRead & Pick<Parameters<Service['changeRequestFileContents']>[2], 'path' | 'previousPath' | 'status' | 'binary'>) => Promise<{
            original: string;
            modified: string;
        }>;
        liveSummaries: ({ session, refs, issueRefs }: {
            session: ProviderSession;
        } & Parameters<Service['liveSummaries']>[0]) => Promise<{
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
        referencesAcross: ({ body, validateReadContext }: {
            body: SourceControlJson;
            validateReadContext(context: ReadContextRequest): Promise<ProviderReadContext | null>;
        }) => Promise<{
            items: never[];
            cursor: null;
            hasMore: boolean;
            total: number;
            repositories: {
                directory: string;
                status: 'no-repo';
            }[];
        } | {
            items: ({
                body: string;
                bodyTruncated: boolean;
                number: number;
                title: string;
                url: string;
                createdAt: string | null;
                updatedAt: string | null;
                author: {
                    login: string;
                    avatarUrl?: string;
                } | null;
                labels: {
                    name: string;
                    color?: string;
                }[];
                commentCount: number;
                sourceRepo: {
                    owner: string;
                    repo: string;
                    source: "origin" | "upstream";
                };
                kind: 'issue';
                state: "completed" | "open";
                directory: string;
            } | {
                body: string;
                bodyTruncated: boolean;
                number: number;
                title: string;
                url: string;
                createdAt: string | null;
                updatedAt: string | null;
                author: {
                    login: string;
                    avatarUrl?: string;
                } | null;
                labels: {
                    name: string;
                    color?: string;
                }[];
                commentCount: number;
                sourceRepo: {
                    owner: string;
                    repo: string;
                    source: "origin" | "upstream";
                };
                kind: 'pull';
                state: string;
                draft: boolean;
                head: string;
                base: string;
                headSha: string;
                headRepo: {
                    owner: string;
                    repo: string;
                    url: string;
                    cloneUrl?: string;
                    sshUrl?: string;
                } | null;
                directory: string;
            })[];
            cursor: string | null;
            hasMore: boolean;
            total: number;
            repositories: ({
                directory: string;
                status: "disconnected" | "error" | "invalid-context" | "no-repo";
                repo?: undefined;
            } | {
                directory: string;
                status: 'included';
                repo: {
                    owner: string;
                    repo: string;
                    url: string;
                };
            })[];
        }>;
        readChangeRequestHead: ({ session, directory, remote, number }: NumberedRead) => Promise<{
            project: {
                id: string;
                owner: string;
                name: string;
            };
            headSha: string;
            headBranch: string;
            headOwner: string;
        }>;
        resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: NumberedRead & {
            context: ProviderReadContext;
            project: SourceControlMutationTarget['project'];
            expectedHeadSha: string;
            requestedRemoteName: string;
        }) => Promise<Readonly<{
            context: ProviderReadContext;
            sourceProject: {
                id: string;
                owner: string;
                name: string;
            };
            targetProject: {
                id: string;
                owner: string;
                name: string;
            };
            classification: "contributor-fork" | "same-repository";
            headSha: string;
            headRef: `refs/heads/${string}`;
            endpoint: string;
            requestedRemoteName: string;
        }>>;
    }>;
    mutations: Readonly<{
        routes: readonly string[];
        prepare: (request: Parameters<({ route, input, context, actor, credential }: {
            route: string;
            input: SourceControlJson;
            context: import("../source-control/binding-service-contracts.js").MutationContextInput;
            actor: import("../source-control/provider-contract.js").AccountIdentity;
            credential: {
                accountId: string;
                credentialRevision: number;
            };
        }) => {
            kind: string;
            input: StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        }>[0]) => {
            kind: string;
            input: StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        };
        classifyError: typeof classifyNotAppliedMutationError;
        resolveTarget: (step: ResolveInput) => Promise<{
            providerTarget: {
                sourceRepoId: number;
                sourceOwner: string;
                repoId: number;
                owner: string;
                name: string;
            };
            target: SourceControlMutationTarget;
        }> | Promise<{
            providerTarget: {
                repoId: number;
                owner: string;
                name: string;
                number: number;
            };
            target: SourceControlMutationTarget;
        }> | {
            providerTarget: {
                repoId: number;
                owner: any;
                name: any;
                number: any;
            };
            target: any;
        };
        perform: <K extends Route>({ session, route, input, resolved }: MutationCall<K>) => Promise<object>;
        reconcile: <K extends Route>({ session, route, input, resolved }: MutationCall<K>) => Promise<{
            state: string;
            result?: object;
        }> | {
            state: string;
            result?: object;
        };
    }>;
}>;
export {};
