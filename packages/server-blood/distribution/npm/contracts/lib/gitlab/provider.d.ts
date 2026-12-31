import type { SourceControlReviewSummary } from '@openchamber/sdk';
import { resolveGitLabClientId } from './device-flow.js';
import { classifyGitLabFailure } from './network.js';
import { createGitLabClient, createGitLabDownloader } from './client.js';
import { createGitLabResourceService } from './resources.js';
import { accountView, cliAccountView } from './account-views.js';
import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { AccountEvents, AccountIdentity, ProviderDescriptor, ProviderMutationContext, ProviderReadContext, ProviderSession } from '../source-control/provider-contract.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { MutationContextInput } from '../source-control/binding-service-contracts.js';
import type { MutationRecord } from '../source-control/mutation-storage.js';
import type { GitLabResourceOptions } from './resources.js';
import type { GlabLookupOptions } from './glab-credential.js';
import type { GitLabUser } from './user.js';
type AuthStore = ReturnType<typeof createSourceControlAuthStore>;
type Store = ReturnType<AuthStore['section']>;
export type GitLabProviderOptions = {
    descriptor?: ProviderDescriptor;
    events: Pick<AccountEvents, 'connected' | 'invalidated' | 'removed'>;
    readSettings?: Parameters<typeof resolveGitLabClientId>[1];
    fetch?: typeof fetch | undefined;
    timeoutMs?: number;
    execFile?: GlabLookupOptions['execFile'];
    cliTimeoutMs?: GlabLookupOptions['timeoutMs'];
    createClient?: typeof createGitLabClient;
    createDownloader?: typeof createGitLabDownloader;
    createResourceService?: typeof createGitLabResourceService;
    resolveProjects?: GitLabResourceOptions['resolveProjects'];
} & ({
    authStore: AuthStore;
    store?: undefined;
} | {
    authStore?: AuthStore;
    store: Store;
});
type Service = ReturnType<typeof createGitLabResourceService>;
type Digest = Record<string, SourceControlJson | undefined>;
type Normalized = {
    digest: Digest;
};
type WithBody = Normalized & {
    body: string;
};
type WithTitle = Normalized & {
    title: string;
    body?: string;
};
type WithNote = Normalized & {
    commentId: string;
};
type WithThread = Normalized & {
    threadId: string;
};
type WithState = Normalized & {
    state: 'open' | 'closed';
};
type WithNames = Normalized & {
    names: string[];
};
type CreateInput = WithTitle & {
    draft: boolean;
    remote?: string;
    headRemote?: string;
};
type ExistingResolution = Pick<Awaited<ReturnType<Service['resolveChangeRequestMutation']>>, 'providerTarget' | 'target'>;
type CreateResolution = Awaited<ReturnType<Service['resolveCreateMutation']>> & {
    target: SourceControlMutationTarget & {
        head: string;
        base: string;
    };
};
type Position = Parameters<Service['addReviewComment']>[0]['position'];
type Inputs = import('./change-request-writes.js').ChangeRequestWriteInputs & {
    '/pr/create': CreateInput;
    '/pr/update': WithTitle;
    '/pr/merge': Normalized & {
        method: string;
    };
    '/pr/ready': Normalized;
    '/pr/draft': Normalized;
    '/pr/comment': WithBody;
    '/pr/thread/start': WithBody;
    '/pr/thread/reply': WithThread & WithBody;
    '/pr/thread/resolve': WithThread & {
        resolved: boolean;
    };
    '/issues/comment': WithBody;
    '/issues/update': WithTitle;
    '/pr/comment/update': WithNote & WithBody;
    '/pr/comment/delete': WithNote;
    '/issues/comment/update': WithNote & WithBody;
    '/issues/comment/delete': WithNote;
    '/pr/review': Normalized & {
        verdict: string;
        body: string | undefined;
    };
    '/pr/review/comment': WithBody & {
        position: Position;
    };
    '/pr/review/comment/update': WithNote & WithBody;
    '/pr/review/comment/delete': WithNote;
    '/pr/review/discard': Normalized;
    '/pr/review/dismiss': Normalized;
    '/pr/state': WithState;
    '/issues/state': WithState;
    '/pr/labels': WithNames;
    '/issues/labels': WithNames;
    '/pr/reviewers': WithNames;
    '/issues/assignees': WithNames;
};
type Route = keyof Inputs;
type Resolutions = {
    [K in Route]: K extends '/pr/create' ? CreateResolution : ExistingResolution;
};
type Outcome = {
    state: string;
    result?: object;
};
type NumberedTarget = SourceControlMutationTarget & {
    number: number;
};
type NumberedContext = Omit<ProviderMutationContext, 'target'> & {
    target: ProviderMutationContext['target'] & {
        number: number;
    };
};
type ResolveInput = {
    session: ProviderSession;
} & ({
    context: ProviderMutationContext;
    kind: 'change-request-create';
    input: CreateInput;
    replayOf?: MutationRecord;
} | {
    context: NumberedContext;
    kind: string;
    input: Inputs[Route];
    replayOf?: Omit<MutationRecord, 'target'> & {
        target: NumberedTarget;
    };
});
type MutationStep<K extends Route> = {
    route: K;
    kind: string;
    session: ProviderSession;
    input: Inputs[K];
    resolved: Resolutions[K];
};
type PrepareInput<K extends Route> = {
    route: K;
    input: SourceControlJsonObject;
    context: MutationContextInput;
    actor: AccountIdentity;
    credential: {
        accountId: string;
        credentialRevision: number;
    };
};
type Instance = {
    instance: string;
};
type Account = Instance & {
    accountId: string;
};
type ReadInput = {
    session: ProviderSession;
    directory: string;
    remote?: string | undefined;
};
type LinkedRead = {
    context?: Pick<ProviderReadContext, 'linked'>;
};
type ProjectRead = ReadInput & {
    project?: Parameters<Service['reviewState']>[2];
};
type NumberedRead = ProjectRead & {
    number: number;
};
type PatchRead = ReadInput & {
    number: number;
    sourceRepo?: {
        owner: string;
        repo: string;
    } | null | undefined;
    linked?: boolean;
};
type PresentedUser = GitLabUser & {
    provider: string;
    instance: string;
};
type StatusCli = {
    available: boolean;
    disabled: boolean;
    active: boolean;
    user?: PresentedUser;
};
type StatusAccount = ReturnType<typeof accountView> | ReturnType<typeof cliAccountView>;
type AccountStatus = {
    provider: string;
    instance: string;
    status: string;
    connected: boolean;
    accounts: StatusAccount[];
    cli?: StatusCli;
    user?: PresentedUser;
    scope?: string;
    reason?: string;
    message?: unknown;
};
export declare function createProvider(options: GitLabProviderOptions): Readonly<{
    descriptor: ProviderDescriptor | Readonly<{
        id: "gitlab";
        label: "GitLab";
        terminology: Readonly<{
            changeRequest: "mergeRequest";
            ci: "pipeline";
        }>;
        referencePrefix: Readonly<{
            changeRequest: "!";
            issue: "#";
        }>;
        iconId: "gitlab";
        instance: Readonly<{
            form: "origin";
            defaultInstances: readonly string[];
            normalize: (raw: string | undefined) => string;
            origin: (instance: string) => URL;
        }>;
        repositoryPath: "namespace/name";
        capabilities: Readonly<{
            projects: true;
            issues: true;
            changeRequests: true;
            draftChangeRequests: true;
            draftConversion: true;
            merge: Readonly<{
                methods: readonly ["merge", "squash"];
            }>;
            ci: true;
            comments: true;
            commentEdit: true;
            reviews: true;
            state: true;
            labels: true;
            reviewers: true;
            reviewThreads: Readonly<{
                start: true;
                reply: true;
                resolve: true;
            }>;
            reviewDismiss: "own";
            reviewDrafts: Readonly<{
                fileComments: true;
            }>;
            uploads: true;
            stacks: true;
            changeRequestPatch: true;
            liveSummaries: true;
            referencePicker: false;
            multipleAccounts: true;
        }>;
        authMethods: Readonly<{
            device: true;
            pat: true;
            cli: Readonly<{
                tool: "glab";
            }>;
        }>;
        transport: Readonly<{
            httpsUsername: Readonly<{
                kind: "fixed";
                value: "oauth2";
            }>;
            managedHttpsInstances: "any";
            appendDotGitToHttpsClone: true;
        }>;
        urls: Readonly<{
            thread: Readonly<{
                hosts: "any";
                pattern: RegExp;
            }>;
        }>;
        trackedItems: Readonly<{
            nestedOwners: true;
            defaultInstance: null;
            batchLimit: 50;
        }>;
        limits: Readonly<{
            commentMaxLength: 1000000;
            reviewerId: RegExp;
            labelsMax: 100;
            reviewersMax: 50;
        }>;
        identity: Readonly<{
            noReplyEmail: null;
        }>;
        settings: readonly (Readonly<{
            key: "instance";
            type: "instance-url";
            secret: false;
            scope: "instance";
        }> | Readonly<{
            key: "sshUrl";
            type: "instance-url";
            secret: false;
            scope: "instance";
        }> | Readonly<{
            key: "token";
            type: "personal-access-token";
            secret: true;
            scope: "instance";
        }>)[];
        instances: Readonly<{
            legacyFlow: null;
        }>;
        presentation: Readonly<{
            sharedNumberSpace: false;
            abbreviation: "MR";
            promptNoun: "merge request";
            icon: Readonly<{
                sprite: "gitlab";
            }>;
            instances: Readonly<{
                multiple: true;
                allowLoopbackHttp: true;
                allowPort: true;
                reserved: readonly never[];
                placeholder: "https://gitlab.example.com";
            }>;
            cliTransport: false;
            token: Readonly<{
                scopes: readonly string[];
                createPath: "/-/user_settings/personal_access_tokens";
            }>;
            urls: Readonly<{
                changeRequest: readonly string[];
                issue: readonly string[];
                commit: readonly string[];
                user: readonly string[];
            }>;
            features: Readonly<{
                referenceSearch: false;
                referenceDetail: false;
                listStatuses: false;
                referencesAcross: false;
                startThread: true;
                reviewDrafts: true;
                reviewDraftFileComments: true;
                authorCanReview: true;
                projectUploads: true;
                issueCloseReason: false;
                issueAssignees: true;
                issueEdit: true;
                baseChange: true;
                updateBranch: false;
                rebase: true;
                changeRequestEdit: true;
                commentEdit: true;
                changeRequestTemplates: readonly string[];
            }>;
        }>;
    }>;
    classifyFailure: typeof classifyGitLabFailure;
    auth: Readonly<{
        readSshUrl: ({ instance }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        ownsHost: (input: Parameters<typeof import("../source-control/origin-instance.js").ownedOriginInstance>[0] & Parameters<typeof import("../source-control/ssh-url.js").ownedSshInstance>[0]) => string | null;
        capabilities: ({ instance: origin, noDeviceGrant }: Instance & {
            noDeviceGrant?: boolean;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: {
                    available: boolean;
                    reason: string;
                } | {
                    available: boolean;
                    reason: string;
                } | {
                    reason?: undefined;
                    available: boolean;
                };
                pat: {
                    available: boolean;
                    reason: string;
                } | {
                    reason?: undefined;
                    available: boolean;
                } | {
                    reason?: undefined;
                    available: boolean;
                };
                cli: {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: Instance) => Promise<AccountStatus>;
        accounts: ({ instance: origin }: Instance) => Promise<{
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
        startDeviceFlow: ({ instance: origin }: Instance) => Promise<{
            flow: {
                deviceCode: string;
                clientId: string;
                expiresIn: number;
            };
            result: {
                userCode: string;
                verificationUri: string;
                expiresIn: number;
                interval: number;
                verificationUriComplete?: string;
            };
        }>;
        completeDeviceFlow: ({ instance: origin, deviceCode, clientId }: Instance & {
            deviceCode: string;
            clientId: string;
        }, { consume }: {
            consume(): void;
        }) => Promise<{
            pending: boolean;
            body: {
                connected: boolean;
                status: "authorization_pending" | "slow_down";
                error?: undefined;
                user?: undefined;
                scope?: undefined;
            };
        } | {
            pending: boolean;
            body: {
                connected: boolean;
                status: unknown;
                error: unknown;
                user?: undefined;
                scope?: undefined;
            };
        } | {
            pending: boolean;
            body: {
                status?: undefined;
                error?: undefined;
                connected: boolean;
                user: GitLabUser;
                scope: string;
            };
        }>;
        connectToken: ({ instance: origin, token }: Instance & {
            token: string;
        }) => Promise<{
            connected: boolean;
            user: GitLabUser;
        }>;
        activate: ({ instance: origin, accountId }: Account) => Promise<AccountStatus>;
        setCliDisabled: ({ instance: origin, disabled }: Instance & {
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        remove: ({ instance: origin, accountId }: Account) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: Instance & {
            accountId?: string;
        }) => Promise<ProviderSession>;
        invalidateAccount: ({ instance: origin, accountId, persisted, renew }: Account & {
            persisted?: boolean;
            renew?: boolean;
        }) => Promise<boolean>;
        refreshOAuthToken: ({ instance: origin, refreshToken }: Instance & {
            refreshToken: string;
        }) => Promise<{
            refreshToken?: string;
            expiresIn?: number;
            accessToken: string;
        }>;
        readCurrentAccountId: ({ instance: origin }: Instance) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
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
    }>;
    transport: Readonly<{
        readCredential: ({ instance, credentialId, credentialRevision }: Instance & {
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
            project: import("./mappers.js").GitLabMappedProject;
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
            project: import("./mappers.js").GitLabMappedProject;
            branch: string;
            changeRequest: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>;
            ci: {
                summary: import("./mappers.js").GitLabMappedCISummary;
                runs: import("./mappers.js").GitLabMappedCIRun[];
            } | null;
            canMerge: boolean;
            resolvedRemoteName: string | null;
            defaultBranch: string | null;
        }>;
        listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listChangeRequests']>[1]>) => Promise<{
            items: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>[];
            page: number;
            hasMore: boolean;
        }>;
        reviewState: ({ session, directory, project, number, remote }: NumberedRead) => Promise<{
            connected: boolean;
            viewerIsAuthor: boolean;
            headSha: string | number | boolean | import("../shared/json-values.js").JsonValue[] | import("../shared/json-values.js").JsonObject | undefined;
            draft: {
                id: string;
                body: string;
                comments: any;
            } | null;
            threads: any;
            truncated: boolean;
        }>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeTimeline, includeReferences }: NumberedRead & LinkedRead & NonNullable<Parameters<Service['changeRequestContext']>[2]>) => Promise<{
            reviews?: undefined;
            branchWriteAccess?: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("./mappers.js").GitLabMappedProject;
            changeRequest: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>;
            issueComments: {
                provider: string;
                instance: string;
                id: string;
                url: import("../shared/json-values.js").JsonValue;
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
                url: import("../shared/json-values.js").JsonValue;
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
            project: import("./mappers.js").GitLabMappedProject;
            changeRequest: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>;
            issueComments: {
                provider: string;
                instance: string;
                id: string;
                url: import("../shared/json-values.js").JsonValue;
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
                url: import("../shared/json-values.js").JsonValue;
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
            project: import("./mappers.js").GitLabMappedProject;
            changeRequest: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>;
            issueComments: {
                provider: string;
                instance: string;
                id: string;
                url: import("../shared/json-values.js").JsonValue;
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
                url: import("../shared/json-values.js").JsonValue;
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
            project: import("./mappers.js").GitLabMappedProject;
            changeRequest: import("./mappers.js").GitLabMappedMergeRequest<import("./mappers.js").GitLabMappedProject>;
            issueComments: {
                provider: string;
                instance: string;
                id: string;
                url: import("../shared/json-values.js").JsonValue;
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
                url: import("../shared/json-values.js").JsonValue;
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
        listIssues: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listIssues']>[1]>) => Promise<{
            items: import("./mappers.js").GitLabMappedIssue<import("./mappers.js").GitLabMappedProject>[];
            page: number;
            hasMore: boolean;
        }>;
        getIssue: ({ session, context, directory, number, project, remote, includeReferences }: NumberedRead & LinkedRead & {
            includeReferences?: boolean;
        }) => Promise<(import("./mappers.js").GitLabMappedIssue<import("./mappers.js").GitLabMappedProject> & {
            writeAccess?: boolean;
        }) | (import("./mappers.js").GitLabMappedIssue<import("./mappers.js").GitLabMappedProject> & {
            writeAccess?: boolean;
        } & Partial<{
            references?: import("./references.js").GitLabReferenceLink[];
        }>)>;
        issueComments: ({ session, context, directory, number, project, remote }: NumberedRead & LinkedRead) => Promise<{
            provider: string;
            instance: string;
            id: string;
            url: import("../shared/json-values.js").JsonValue;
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
            upstream: import("./mappers.js").GitLabMappedProject;
        }>;
        projectBranches: ({ session, directory, project, remote }: ProjectRead) => Promise<string[]>;
        listLabels: ({ session, directory, project, remote }: ProjectRead) => Promise<({
            name: string;
            color: string;
        } | {
            color?: undefined;
            name: string;
        })[]>;
        listReviewerCandidates: ({ session, directory, project, remote, role }: ProjectRead & {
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
        readUpload: ({ session, context, directory, project, remote, secret, filename, range, signal }: ProjectRead & LinkedRead & Parameters<Service['readUpload']>[3]) => Promise<Response>;
        readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }: PatchRead) => Promise<{
            patch: string;
            meta: {
                owner: any;
                repo: any;
                number: number;
            };
        }>;
        readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }: PatchRead & Pick<Parameters<Service['changeRequestFileContents']>[2], 'path' | 'previousPath' | 'status' | 'binary'>) => Promise<{
            original: string;
            modified: string;
        }>;
        liveSummaries: ({ session, refs, issueRefs, details }: {
            session: ProviderSession;
        } & Parameters<Service['liveSummaries']>[0]) => Promise<{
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
        readChangeRequestHead: ({ session, directory, remote, number }: NumberedRead) => Promise<{
            project: {
                id: any;
                owner: any;
                name: any;
            };
            headSha: string;
            headBranch: string;
            headOwner: any;
        }>;
        resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: NumberedRead & {
            context: ProviderReadContext;
            project: SourceControlMutationTarget['project'];
            expectedHeadSha: string;
            requestedRemoteName: string;
        }) => Promise<Readonly<{
            context: ProviderReadContext;
            sourceProject: {
                id: any;
                owner: any;
                name: any;
            };
            targetProject: {
                id: any;
                owner: any;
                name: any;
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
        prepare: <K extends Route>({ route, input, context, actor, credential }: PrepareInput<K>) => {
            kind: string;
            input: Inputs[K];
            digest: (target: SourceControlMutationTarget) => string;
        };
        resolveTarget: (step: ResolveInput) => Promise<{
            providerTarget: {
                sourceProjectId: any;
                targetProjectId: any;
            };
            target: SourceControlMutationTarget;
        }> | Promise<{
            providerTarget: {
                projectId: any;
                number: number;
            };
            target: SourceControlMutationTarget;
        }> | {
            providerTarget: {
                projectId: any;
                number: any;
            };
            target: any;
        };
        perform: <K extends Route>({ session, route, input, resolved }: MutationStep<K>) => Promise<object>;
        reconcile: <K extends Route>({ session, route, input, resolved }: MutationStep<K>) => Outcome | Promise<Outcome>;
    }>;
}>;
export {};
