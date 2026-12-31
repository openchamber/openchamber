import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget, SourceControlReviewSummary } from '@openchamber/sdk';
import type { GiteaFamilyProviderOptions } from '../gitea/provider.js';
import type { ProviderDescriptor } from '../source-control/provider-contract.js';
type Options<Family extends GiteaFamilyProviderOptions> = Family extends GiteaFamilyProviderOptions ? Omit<Family, 'descriptor' | 'edition'> & {
    descriptor?: ProviderDescriptor;
} : never;
export type ForgejoProviderOptions = Options<GiteaFamilyProviderOptions>;
export declare function createProvider({ descriptor, ...services }: ForgejoProviderOptions): Readonly<{
    descriptor: ProviderDescriptor;
    classifyFailure: typeof import("../gitea/client.js").classifyGiteaFailure;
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
        }) => Promise<Readonly<import("../source-control/provider-contract.js").ProviderSession>>;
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
        }) => Promise<Readonly<import("../source-control/provider-contract.js").ProviderSession>>;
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
        changeRequestStatus: ({ session, directory, branch, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            branch: string;
        }) => Promise<{
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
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
            project: import("../gitea/mappers.js").GiteaProject;
            branch: string;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
            canMerge: boolean;
            resolvedRemoteName: string | null;
            defaultBranch: string | null;
        }>;
        listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & NonNullable<Parameters<(directory: string, options?: {
            labels?: string[] | undefined;
            page?: number | undefined;
            remote?: string | null | undefined;
            people?: string | undefined;
            query?: string | undefined;
            state?: string | undefined;
        }) => Promise<{
            items: import("../gitea/mappers.js").GiteaPull[];
            page: number;
            hasMore: boolean;
        }>>[1]>) => Promise<{
            items: import("../gitea/mappers.js").GiteaPull[];
            page: number;
            hasMore: boolean;
        }>;
        changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeTimeline, includeReferences }: ({
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) & {
            context?: Pick<import("../source-control/provider-contract.js").ProviderReadContext, 'linked'>;
        } & NonNullable<Parameters<(directory: string, number: number, options?: {
            remote?: string | null | undefined;
            linked?: boolean | undefined;
            project?: {
                owner: string;
                name: string;
            } | null | undefined;
            includeReferences?: boolean | undefined;
        } & {
            includeDiff?: boolean | undefined;
            includeTimeline?: boolean | undefined;
        }) => Promise<{
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
        } | {
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
        } | {
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            reviews: SourceControlReviewSummary[];
            reviewerStates: import("../gitea/mappers.js").GiteaReviewerState[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            reviews: SourceControlReviewSummary[];
            reviewerStates: import("../gitea/mappers.js").GiteaReviewerState[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
            commits: {
                sha: string;
                headline: string;
                authorName: string | null;
                committedAt: string | null;
                url: string | null;
            }[];
            commitsComplete: boolean;
        }>>[2]> & {
            includeCIDetails?: boolean;
        }) => Promise<{
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
        } | {
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
            } | null;
        } | {
            branchWriteAccess?: boolean;
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            reviews: SourceControlReviewSummary[];
            reviewerStates: import("../gitea/mappers.js").GiteaReviewerState[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews?: undefined;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
            reviewers: import("../gitea/mappers.js").GiteaUser[];
            verdicts: import("../gitea/mappers.js").GiteaVerdict[];
            reviews: SourceControlReviewSummary[];
            reviewerStates: import("../gitea/mappers.js").GiteaReviewerState[];
            references?: import("../gitea/references.js").GiteaReferenceLink[];
            canDismissReviews: boolean;
            identity: {
                provider: string;
                instance: string;
            };
            project: import("../gitea/mappers.js").GiteaProject;
            changeRequest: import("../gitea/mappers.js").GiteaPull;
            issueComments: import("../gitea/mappers.js").GiteaComment[];
            reviewComments: import("../gitea/mappers.js").GiteaComment[];
            files: import("../gitea/mappers.js").GiteaChangedFile[];
            diff: string | null;
            ci: {
                summary: {
                    state: "failure" | "pending" | "success" | "unknown";
                    total: number;
                    success: number;
                    failure: number;
                    pending: number;
                };
                runs: import("../gitea/mappers.js").GiteaCheckRun[];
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
        reviewState: ({ session, directory, project, number, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) => Promise<{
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
        listIssues: ({ session, directory, page, query, state, people, labels, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & NonNullable<Parameters<(directory: string, options?: {
            labels?: string[] | undefined;
            page?: number | undefined;
            remote?: string | null | undefined;
            people?: string | undefined;
            query?: string | undefined;
            state?: string | undefined;
        }) => Promise<{
            items: import("../gitea/mappers.js").GiteaIssue[];
            page: number;
            hasMore: boolean;
        }>>[1]>) => Promise<{
            items: import("../gitea/mappers.js").GiteaIssue[];
            page: number;
            hasMore: boolean;
        }>;
        getIssue: ({ session, context, directory, number, project, remote, includeReferences }: ({
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) & {
            context?: Pick<import("../source-control/provider-contract.js").ProviderReadContext, 'linked'>;
        } & {
            includeReferences?: boolean;
        }) => Promise<import("../gitea/mappers.js").GiteaIssue | (import("../gitea/mappers.js").GiteaIdentity & {
            id: string;
            number: number;
            project: import("../gitea/mappers.js").GiteaProject;
            title: string;
            url: string;
            body?: string;
            author?: import("../gitea/mappers.js").GiteaUser;
            labels: import("../gitea/mappers.js").GiteaLabel[];
            createdAt?: string;
            updatedAt?: string;
        } & {
            state: 'open' | 'closed';
            assignees?: import("../gitea/mappers.js").GiteaUser[];
        } & Partial<{
            references?: import("../gitea/references.js").GiteaReferenceLink[];
        }>)>;
        issueComments: ({ session, context, directory, number, project, remote }: ({
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) & {
            context?: Pick<import("../source-control/provider-contract.js").ProviderReadContext, 'linked'>;
        }) => Promise<import("../gitea/mappers.js").GiteaComment[]>;
        projectUpstream: ({ session, directory, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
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
            upstream: import("../gitea/mappers.js").GiteaProject;
        }>;
        projectBranches: ({ session, directory, project, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & Pick<{
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }, 'project'>) => Promise<string[]>;
        listLabels: ({ session, directory, project, remote }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & Pick<{
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }, 'project'>) => Promise<({
            name: string;
            color: string;
        } | {
            color?: undefined;
            name: string;
        })[]>;
        listReviewerCandidates: ({ session, directory, project, remote, role }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & Pick<{
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }, 'project'> & {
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
        readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            sourceRepo?: {
                owner: string;
                repo: string;
            } | null | undefined;
            linked?: boolean;
        }) => Promise<{
            patch: string;
            meta: {
                owner: string;
                repo: string;
                number: number;
            };
        }>;
        readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }: ({
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            sourceRepo?: {
                owner: string;
                repo: string;
            } | null | undefined;
            linked?: boolean;
        }) & Pick<Parameters<(directory: string, number: number, { project, remote, path, previousPath, status, binary, linked }: {
            remote?: string | null | undefined;
            linked?: boolean | undefined;
            project?: {
                owner: string;
                name: string;
            } | null | undefined;
            includeReferences?: boolean | undefined;
        } & {
            path: string;
            previousPath?: string | undefined;
            status?: string | undefined;
            binary?: boolean | undefined;
        }) => Promise<{
            original: string;
            modified: string;
        }>>[2], 'path' | 'previousPath' | 'status' | 'binary'>) => Promise<{
            original: string;
            modified: string;
        }>;
        liveSummaries: ({ session, refs, issueRefs }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
        } & Parameters<({ refs, issueRefs }: {
            refs?: {
                owner: string;
                repo: string;
                number: number;
            }[] | undefined;
            issueRefs?: {
                owner: string;
                repo: string;
                number: number;
            }[] | undefined;
        }) => Promise<{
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
                checks: import("../gitea/mappers.js").GiteaCheckSummary | null;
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
        }>>[0]) => Promise<{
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
                checks: import("../gitea/mappers.js").GiteaCheckSummary | null;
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
            validateReadContext(context: import("../source-control/provider-contract.js").ReadContextRequest): Promise<import("../source-control/provider-contract.js").ProviderReadContext | null>;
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
        readChangeRequestHead: ({ session, directory, remote, number }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) => Promise<{
            project: {
                id: string;
                owner: string;
                name: string;
            };
            headSha: string;
            headBranch: string;
            headOwner: string;
        }>;
        resolveChangeRequestSource: ({ session, context, project, number, expectedHeadSha, requestedRemoteName }: ({
            session: import("../source-control/provider-contract.js").ProviderSession;
            directory: string;
            remote?: Parameters<(directory: string, branch: string, remote?: string | null | undefined) => Promise<{
                identity: {
                    provider: string;
                    instance: string;
                };
                project: import("../gitea/mappers.js").GiteaProject;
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
                project: import("../gitea/mappers.js").GiteaProject;
                branch: string;
                changeRequest: import("../gitea/mappers.js").GiteaPull;
                ci: {
                    summary: {
                        state: "failure" | "pending" | "success" | "unknown";
                        total: number;
                        success: number;
                        failure: number;
                        pending: number;
                    };
                    runs: import("../gitea/mappers.js").GiteaCheckRun[];
                } | null;
                canMerge: boolean;
                resolvedRemoteName: string | null;
                defaultBranch: string | null;
            }>>[2];
        } & {
            number: number;
            project?: Parameters<(directory: string, number: number, project?: {
                owner: string;
                name: string;
            } | null | undefined, remote?: string | null | undefined) => Promise<{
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
            }>>[2];
        }) & {
            context: import("../source-control/provider-contract.js").ProviderReadContext;
            project: SourceControlMutationTarget;
            expectedHeadSha: string;
            requestedRemoteName: string;
        }) => Promise<Readonly<{
            context: import("../source-control/provider-contract.js").ProviderReadContext;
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
            input: SourceControlJsonObject;
            context: import("../source-control/binding-service-contracts.js").MutationContextInput;
            actor: import("../source-control/provider-contract.js").AccountIdentity;
            credential: {
                accountId: string;
                credentialRevision: number;
            };
        }) => {
            kind: string;
            input: import("../source-control/standard-mutations.js").StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        }>[0]) => {
            kind: string;
            input: import("../source-control/standard-mutations.js").StandardMutationInput;
            digest: (target: SourceControlMutationTarget) => string;
        };
        classifyError: typeof import("../source-control/mutation-classification.js").classifyNotAppliedMutationError;
        resolveTarget: (step: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            input: import("../source-control/standard-mutations.js").StandardMutationInput;
        } & ({
            context: import("../source-control/provider-contract.js").ProviderMutationContext;
            kind: 'change-request-create';
            replayOf?: import("../source-control/mutation-storage.js").MutationRecord;
        } | {
            context: import("../source-control/provider-contract.js").ProviderMutationContext & {
                target: import("../source-control/binding-service-contracts.js").BindingMutationTarget & {
                    number: number;
                };
            };
            kind: string;
            replayOf?: Omit<import("../source-control/mutation-storage.js").MutationRecord, 'target'> & {
                target: any;
            };
        })) => Promise<{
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
        perform: <K extends keyof {
            '/pr/create': {
                input: (import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                }) & {
                    draft: boolean;
                };
                resolved: {
                    providerTarget: {
                        sourceRepoId: number;
                        sourceOwner: string;
                        repoId: number;
                        owner: string;
                        name: string;
                    };
                    target: SourceControlMutationTarget;
                } & {
                    target: SourceControlMutationTarget & {
                        head: string;
                        base: string;
                    };
                };
            };
            '/pr/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/merge': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    method: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/ready': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/draft': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    verdict: "approve" | "comment" | "request-changes";
                    body?: string | undefined;
                }, "verdict">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                } & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    body: string;
                } & {
                    position: ReturnType<typeof import("../source-control/review-position.js").reviewCommentPosition>;
                }, "position">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/discard': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/dismiss': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    reviewId: string;
                    dismissed: boolean;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/reviewers': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/base': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    base: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/update-branch': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    expectedHeadSha: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/assignees': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
        }>({ session, route, input, resolved }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            route: K;
            kind: string;
        } & {
            '/pr/create': {
                input: (import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                }) & {
                    draft: boolean;
                };
                resolved: {
                    providerTarget: {
                        sourceRepoId: number;
                        sourceOwner: string;
                        repoId: number;
                        owner: string;
                        name: string;
                    };
                    target: SourceControlMutationTarget;
                } & {
                    target: SourceControlMutationTarget & {
                        head: string;
                        base: string;
                    };
                };
            };
            '/pr/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/merge': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    method: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/ready': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/draft': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    verdict: "approve" | "comment" | "request-changes";
                    body?: string | undefined;
                }, "verdict">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                } & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    body: string;
                } & {
                    position: ReturnType<typeof import("../source-control/review-position.js").reviewCommentPosition>;
                }, "position">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/discard': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/dismiss': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    reviewId: string;
                    dismissed: boolean;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/reviewers': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/base': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    base: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/update-branch': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    expectedHeadSha: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/assignees': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
        }[K]) => Promise<object>;
        reconcile: <K extends keyof {
            '/pr/create': {
                input: (import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                }) & {
                    draft: boolean;
                };
                resolved: {
                    providerTarget: {
                        sourceRepoId: number;
                        sourceOwner: string;
                        repoId: number;
                        owner: string;
                        name: string;
                    };
                    target: SourceControlMutationTarget;
                } & {
                    target: SourceControlMutationTarget & {
                        head: string;
                        base: string;
                    };
                };
            };
            '/pr/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/merge': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    method: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/ready': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/draft': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    verdict: "approve" | "comment" | "request-changes";
                    body?: string | undefined;
                }, "verdict">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                } & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    body: string;
                } & {
                    position: ReturnType<typeof import("../source-control/review-position.js").reviewCommentPosition>;
                }, "position">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/discard': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/dismiss': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    reviewId: string;
                    dismissed: boolean;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/reviewers': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/base': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    base: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/update-branch': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    expectedHeadSha: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/assignees': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
        }>({ session, route, input, resolved }: {
            session: import("../source-control/provider-contract.js").ProviderSession;
            route: K;
            kind: string;
        } & {
            '/pr/create': {
                input: (import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                }) & {
                    draft: boolean;
                };
                resolved: {
                    providerTarget: {
                        sourceRepoId: number;
                        sourceOwner: string;
                        repoId: number;
                        owner: string;
                        name: string;
                    };
                    target: SourceControlMutationTarget;
                } & {
                    target: SourceControlMutationTarget & {
                        head: string;
                        base: string;
                    };
                };
            };
            '/pr/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/merge': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    method: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/ready': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/draft': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    verdict: "approve" | "comment" | "request-changes";
                    body?: string | undefined;
                }, "verdict">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                } & Pick<{
                    providerTarget: {
                        owner: string;
                        name: string;
                    } & {
                        repoId: number;
                    } & {
                        number: number;
                    };
                    expectedTarget: {
                        base?: any;
                        head?: any;
                        headSha?: any;
                        number?: any;
                    };
                } & {
                    body: string;
                } & {
                    position: ReturnType<typeof import("../source-control/review-position.js").reviewCommentPosition>;
                }, "position">;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/discard': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput;
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/review/dismiss': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    reviewId: string;
                    dismissed: boolean;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    title: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/update': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                } & {
                    body: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/comment/delete': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    commentId: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/state': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    state: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/labels': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/reviewers': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/base': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    base: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/pr/update-branch': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    expectedHeadSha: string;
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
            '/issues/assignees': {
                input: import("../source-control/standard-mutations.js").StandardMutationInput & {
                    names: string[];
                };
                resolved: {
                    providerTarget: {
                        repoId: number;
                        owner: string;
                        name: string;
                        number: number;
                    };
                    target: SourceControlMutationTarget;
                };
            };
        }[K]) => Promise<{
            state: string;
            result?: object;
        }> | {
            state: string;
            result?: object;
        };
    }>;
}>;
export {};
