import { classifyGerritFailure, createGerritClient } from './client.js';
import { createGerritResourceService } from './resources.js';
import type { PatAccountAuthOptions } from '../source-control/pat-account-auth.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { ProviderDescriptor, ProviderMutationContext, ProviderReadContext, ProviderSession } from '../source-control/provider-contract.js';
import type { MutationRecord } from '../source-control/mutation-storage.js';
import type { StandardMutationInput } from '../source-control/standard-mutations.js';
import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { BindingMutationTarget } from '../source-control/binding-service-contracts.js';
type Service = ReturnType<typeof createGerritResourceService>;
type ResourceOptions = Parameters<typeof createGerritResourceService>[0];
type AuthStore = ReturnType<typeof createSourceControlAuthStore>;
export type GerritProviderOptions = {
    descriptor?: ProviderDescriptor;
    events: PatAccountAuthOptions['events'];
    fetch?: typeof fetch | undefined;
    timeoutMs?: number;
    createClient?: typeof createGerritClient;
    createResourceService?: typeof createGerritResourceService;
    resolveProjects?: ResourceOptions['resolveProjects'];
    readLocalRevision?: ResourceOptions['readLocalRevision'];
    readUpstreamBranch?: ResourceOptions['readUpstreamBranch'];
} & ({
    authStore: AuthStore;
    store?: undefined;
} | {
    authStore?: AuthStore;
    store: PatAccountAuthOptions['store'];
});
type ProviderTarget = Parameters<Service['submit']>[0]['providerTarget'];
type Resolved = {
    providerTarget: ProviderTarget;
    target: SourceControlMutationTarget;
};
type NumberedTarget = SourceControlMutationTarget & {
    number: number;
};
type ResolveInput = {
    session: ProviderSession;
    kind: string;
    input: StandardMutationInput;
    context: ProviderMutationContext & {
        target: BindingMutationTarget & {
            number: number;
        };
    };
    replayOf?: Omit<MutationRecord, 'target'> & {
        target: NumberedTarget;
    };
};
type ReadInput = {
    session: ProviderSession;
    directory: string;
    remote?: string | undefined;
};
type Project = {
    owner: string;
    name: string;
};
type NumberedRead = ReadInput & {
    project?: Project | undefined;
    number: number;
};
type FileRead = ReadInput & {
    number: number;
    sourceRepo?: {
        owner: string;
        repo: string;
    } | null | undefined;
    revision?: string;
    linked?: boolean;
};
type ReviewInputs = {
    '/pr/merge': StandardMutationInput;
    '/pr/ready': StandardMutationInput;
    '/pr/draft': StandardMutationInput;
    '/pr/review': StandardMutationInput & Pick<Parameters<Service['vote']>[0], 'votes'>;
    '/pr/review/comment': StandardMutationInput & Pick<Parameters<Service['addReviewComment']>[0], 'position' | 'body'>;
    '/pr/review/comment/update': StandardMutationInput & {
        commentId: string;
        body: string;
    };
    '/pr/review/comment/delete': StandardMutationInput & {
        commentId: string;
    };
    '/pr/review/discard': StandardMutationInput;
    '/pr/comment': StandardMutationInput & {
        body: string;
    };
    '/pr/thread/reply': StandardMutationInput & {
        threadId: string;
        body: string;
    };
    '/pr/state': StandardMutationInput & {
        state: 'open' | 'closed';
    };
    '/pr/reviewers': StandardMutationInput & {
        names: string[];
    };
};
type Route = keyof ReviewInputs;
type MutationCall<K extends Route> = {
    session: ProviderSession;
    route: K;
    kind: string;
    input: ReviewInputs[K];
    resolved: Resolved;
};
export declare function createProvider(options: GerritProviderOptions): Readonly<{
    descriptor: ProviderDescriptor | Readonly<{
        id: "gerrit";
        label: "Gerrit";
        terminology: Readonly<{
            changeRequest: "change";
            ci: "checks";
        }>;
        referencePrefix: Readonly<{
            changeRequest: "#";
            issue: "#";
        }>;
        iconId: "gerrit";
        instance: Readonly<{
            form: "origin";
            defaultInstances: readonly never[];
            normalize: typeof import("./instance.js").normalizeGerritInstance;
            origin: (instance: string) => URL;
        }>;
        repositoryPath: "path";
        projectPathOfRemote: ({ protocol, path }: {
            protocol: string;
            path: string;
        }) => string;
        capabilities: Readonly<{
            projects: true;
            issues: false;
            changeRequests: true;
            draftChangeRequests: true;
            draftConversion: true;
            merge: Readonly<{
                methods: readonly ["submit"];
            }>;
            ci: false;
            comments: true;
            commentEdit: false;
            reviews: true;
            reviewModel: "votes";
            revisions: true;
            createVia: "push";
            state: true;
            labels: false;
            reviewers: true;
            reviewThreads: Readonly<{
                start: false;
                reply: true;
                resolve: false;
            }>;
            reviewDrafts: Readonly<{
                fileComments: true;
            }>;
            uploads: false;
            stacks: true;
            changeRequestPatch: true;
            liveSummaries: true;
            referencePicker: false;
            multipleAccounts: true;
        }>;
        authMethods: Readonly<{
            device: false;
            pat: true;
            cli: false;
        }>;
        transport: Readonly<{
            httpsUsername: Readonly<{
                kind: "login";
            }>;
            managedHttpsInstances: "any";
            appendDotGitToHttpsClone: false;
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
            commentMaxLength: 16384;
            reviewerId: RegExp;
            labelsMax: 0;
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
            key: "username";
            type: "username";
            secret: false;
            scope: "instance";
        }> | Readonly<{
            key: "token";
            type: "http-password";
            secret: true;
            scope: "instance";
        }>)[];
        instances: Readonly<{
            legacyFlow: null;
        }>;
        presentation: Readonly<{
            sharedNumberSpace: true;
            abbreviation: "CL";
            promptNoun: "change";
            icon: Readonly<{
                path: string;
            }>;
            instances: Readonly<{
                multiple: true;
                allowLoopbackHttp: true;
                allowPort: true;
                reserved: readonly never[];
                placeholder: "https://gerrit.example.com";
            }>;
            cliTransport: false;
            token: Readonly<{
                scopes: readonly never[];
                createPath: "/settings/#HTTPCredentials";
            }>;
            urls: Readonly<{
                changeRequest: readonly string[];
                issue: readonly never[];
            }>;
            features: Readonly<{
                referenceSearch: false;
                referenceDetail: false;
                listStatuses: false;
                referencesAcross: false;
                startThread: false;
                reviewDrafts: true;
                reviewDraftFileComments: true;
                authorCanReview: true;
                projectUploads: false;
                issueCloseReason: false;
                commentEdit: false;
                changeRequestTemplates: readonly never[];
                branchHeads: false;
                submitRequirements: true;
            }>;
        }>;
    }>;
    classifyFailure: typeof classifyGerritFailure;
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
            project: import("./contracts.js").GerritProject;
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
            project: import("./contracts.js").GerritProject;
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
            project: import("./contracts.js").GerritProject;
            branch: string;
            resolvedRemoteName: string;
            defaultBranch: string | null;
        } & {
            changeRequest: import("./contracts.js").GerritChange;
            ci: null;
            canMerge: boolean;
            localRevision: {
                sha: string | null;
                changeId: string;
                uploadedAs: number | null;
            };
            stack?: {
                number: null;
                base: string;
                layers: {
                    number: number;
                    title: string;
                    url: string;
                    state: import("./contracts.js").GerritChangeState;
                    draft: boolean;
                    head: string;
                }[];
            } | null;
        })>;
        listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }: ReadInput & NonNullable<Parameters<Service['listChangeRequests']>[1]>) => Promise<{
            items: import("./contracts.js").GerritChange[];
            page: number;
            hasMore: boolean;
        }>;
        reviewState: ({ session, directory, project, number, remote }: NumberedRead) => Promise<{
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
            threads: import("../source-control/provider-contract.js").ChangeRequestThreadSummary[];
            truncated: boolean;
        }>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeTimeline, revision }: NumberedRead & NonNullable<Parameters<Service['changeRequestContext']>[2]> & {
            context?: Pick<ProviderReadContext, 'linked'>;
        }) => Promise<import("./resources.js").GerritChangeContext | {
            identity: import("./contracts.js").GerritIdentity;
            project: import("./contracts.js").GerritProject;
            changeRequest: import("./contracts.js").GerritChange;
            issueComments: import("./contracts.js").GerritComment[];
            reviewComments: import("./contracts.js").GerritComment[];
            files: Array<import("./contracts.js").GerritFile & {
                patch?: string;
            }>;
            diff: string;
            ci: null;
            voteLabels: import("./contracts.js").GerritVoteLabel[];
            submitRequirements: import("./contracts.js").GerritSubmitRequirement[];
            revisions: import("./contracts.js").GerritRevision[];
            reviewerStates?: import("./contracts.js").GerritReviewerState[];
            stack?: {
                number: null;
                base: string;
                layers: {
                    number: number;
                    title: string;
                    url: string;
                    state: import("./contracts.js").GerritChangeState;
                    draft: boolean;
                    head: string;
                }[];
            } | null;
            commits: {
                sha: import("zod").JSONType;
                headline: string;
                authorName: import("zod").JSONType | undefined;
                committedAt: string | null;
                url: string;
            }[];
            commitsComplete: boolean;
            reviewers: import("./contracts.js").GerritUser[];
        }>;
        projectUpstream: ({ session, directory, remote }: ReadInput) => Promise<{
            identity: {
                provider: string;
                instance: string;
            };
            isFork: boolean;
            upstream: null;
        }>;
        projectBranches: ({ session, directory, project, remote }: ReadInput & {
            project?: Project;
        }) => Promise<string[]>;
        listReviewerCandidates: ({ session, directory, project, remote }: ReadInput & {
            project?: Project;
        }) => Promise<{
            id: string;
            login: string;
            avatarUrl?: string;
        }[]>;
        readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, revision, linked }: FileRead) => Promise<{
            patch: string;
            meta: {
                owner: string;
                repo: string;
                number: number;
            };
        }>;
        readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, revision, binary, linked }: FileRead & {
            path: string;
            previousPath?: string | undefined;
            status?: string;
            binary?: boolean | undefined;
        }) => Promise<{
            original: string;
            modified: string;
        }>;
        liveSummaries: ({ session, refs, issueRefs }: {
            session: ProviderSession;
            refs?: Parameters<Service['liveSummaries']>[0]['refs'];
            issueRefs?: Array<{
                owner: string;
                repo: string;
                number: number;
            }>;
        }) => Promise<{
            summaries: import("./contracts.js").GerritLiveSummary[];
            issueSummaries: never[];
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
            project: Project & {
                id: string;
            };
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
            classification: "same-repository";
            headSha: string;
            headRef: string;
            endpoint: string;
            requestedRemoteName: string;
        }>>;
    }>;
    mutations: Readonly<{
        routes: readonly string[];
        prepare: (request: Parameters<({ route, input, context, actor, credential }: {
            route: string;
            input: SourceControlMutationTarget;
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
        resolveTarget: ({ session, context, replayOf }: ResolveInput) => Promise<{
            providerTarget: {
                project: string;
                number: number;
            };
            target: SourceControlMutationTarget;
        }> | {
            providerTarget: {
                project: string;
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
