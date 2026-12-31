import type { ServiceContribution } from '@openchamber/sdk';
import { createBindingService } from './binding-service.js';
import { createGitIdentityProvisioning } from '../git/identity-provisioning.js';
import { createMutationStore } from './mutation-storage.js';
import { createInstanceAliasStore } from './instance-aliases.js';
import { createSourceControlProviders } from './provider-registry.js';
import { registerProviderRoutes } from './provider-routes.js';
import type { Router } from '../shared/http-contracts.js';
import type { AccountIdentity, ProviderDescriptor, ProviderId } from './provider-contract.js';
import type { AccountEventPayloads, BuiltInHostServices } from './provider-registry.js';
import type { BindingIntentRequest, BindingRead, BindingServiceOptions } from './binding-service-contracts.js';
import type { AuditRuntime, createSourceControlAuditStore } from './audit-storage.js';
type BindingService = ReturnType<typeof createBindingService>;
type ProviderRouteOptions = Parameters<typeof registerProviderRoutes>[1];
type TransportAccountLookup = NonNullable<BindingServiceOptions['readTransportAccount']>;
type Invalidation = AccountEventPayloads['invalidated'];
interface ProviderAccountCallbacks {
    onAccountInvalidated?(identity: Invalidation): void | Promise<void>;
    onAccountRemoved?(identity: AccountIdentity): void | Promise<void>;
}
type ProviderDependencies = {
    readonly [Id in keyof BuiltInHostServices]?: NonNullable<BuiltInHostServices[Id]> & ProviderAccountCallbacks;
};
export type SourceControlRouteOptions = ProviderDependencies & Pick<ProviderRouteOptions, 'onMutationSucceeded' | 'onMutationStarting' | 'mutationExecutor' | 'oauthFlowRegistry'> & Pick<BindingServiceOptions, 'resolveTransportRepository' | 'validateManagedSshCredential' | 'readManagedSshCredentialPresentation' | 'resolveCheckoutAuxiliary'> & {
    configRoot?: string;
    providers?: ReturnType<typeof createSourceControlProviders>;
    bindingService?: BindingService;
    mutationStore?: ReturnType<typeof createMutationStore>;
    identityProvisioning?: ReturnType<typeof createGitIdentityProvisioning>;
    auditStore?: ReturnType<typeof createSourceControlAuditStore>;
    runtimeIdentity?: AuditRuntime;
    instanceAliasStore?: ReturnType<typeof createInstanceAliasStore>;
    readTransportAccount?: TransportAccountLookup;
    onRepositoryTransportChanged?(directory: BindingIntentRequest['directory'], read: BindingRead): void | Promise<void>;
};
export declare function registerSourceControlRoutes(app: Router, dependencies?: SourceControlRouteOptions): Readonly<{
    resolveContext: <Directory>(directory: Directory) => Promise<{
        supported: boolean;
        repositoryId: string;
        configRevision: string;
        bare: boolean;
        remotes: {
            name: string;
            fetch: {
                displayUrl: string;
                fingerprint: string;
            };
            push: {
                displayUrl: string;
                fingerprint: string;
            };
        }[];
    }>;
    get: <Directory>(directory: Directory, plannedRemote?: import("./binding-service-contracts.js").PlannedRemote) => Promise<{
        revision: number;
        binding: import("./binding-service-contracts.js").PresentedBinding | null;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
    } | {
        revision: number;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
        binding: {
            providers: Array<import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            }>;
            state: 'bound' | 'needs-attention';
            configRevision: string;
            auxiliary: Array<{
                kind: 'submodule' | 'lfs';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint;
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string;
                readiness: 'ready' | 'confirmation-required';
            }>;
            repositoryId: string;
            revision: number;
            remotes: (Readonly<import("./binding-types.js").SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: ProviderId;
                    instance: string;
                    source: 'oauth' | 'pat' | 'cli';
                    username: string;
                    providerUserId: string;
                } | {
                    status: 'available';
                    transport: 'ssh';
                    fingerprint: string;
                } | {
                    status: 'unavailable';
                };
            } & {
                inherited: true;
            }> | (import("./binding-types.js").SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: ProviderId;
                    instance: string;
                    source: 'oauth' | 'pat' | 'cli';
                    username: string;
                    providerUserId: string;
                } | {
                    status: 'available';
                    transport: 'ssh';
                    fingerprint: string;
                } | {
                    status: 'unavailable';
                };
            }))[];
        };
    }>;
    present: (stored: BindingRead) => Promise<{
        revision: number;
        binding: import("./binding-service-contracts.js").PresentedBinding | null;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
    } | {
        revision: number;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
        binding: {
            providers: Array<import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            }>;
            state: 'bound' | 'needs-attention';
            configRevision: string;
            auxiliary: Array<{
                kind: 'submodule' | 'lfs';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint;
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string;
                readiness: 'ready' | 'confirmation-required';
            }>;
            repositoryId: string;
            revision: number;
            remotes: (Readonly<import("./binding-types.js").SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: ProviderId;
                    instance: string;
                    source: 'oauth' | 'pat' | 'cli';
                    username: string;
                    providerUserId: string;
                } | {
                    status: 'available';
                    transport: 'ssh';
                    fingerprint: string;
                } | {
                    status: 'unavailable';
                };
            } & {
                inherited: true;
            }> | (import("./binding-types.js").SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: ProviderId;
                    instance: string;
                    source: 'oauth' | 'pat' | 'cli';
                    username: string;
                    providerUserId: string;
                } | {
                    status: 'available';
                    transport: 'ssh';
                    fingerprint: string;
                } | {
                    status: 'unavailable';
                };
            }))[];
        };
    }>;
    validateReadContext: (input: import("./provider-contract.js").ReadContextRequest) => Promise<{
        directory: string;
        repositoryId: string;
        provider: string;
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
    }>;
    validateMutationContext: (input: import("./binding-service-contracts.js").MutationContextBody) => Promise<{
        directory: string;
        repositoryId: string;
        provider: string;
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
        idempotencyKey: string;
        target: import("./binding-service-contracts.js").BindingMutationTarget;
    }>;
    validateGitTransportContext: (input: import("./binding-service-contracts.js").TransportContextInput) => Promise<Readonly<import("./binding-service-contracts.js").TransportAuthority>>;
    validateGitAuxiliaryContext: (input: import("./binding-service-contracts.js").AuxiliaryContextInput) => Promise<Readonly<import("./binding-service-contracts.js").AuxiliaryAuthority>>;
    bindClonedRepository: ({ directory, approvedEndpoint, transportMode, credentialId, unverifiedConfirmed, providerAccount, auxiliaryGrants }: import("./binding-service-contracts.js").CloneBindingInput) => Promise<{
        revision: number;
        binding: import("./binding-contract.js").StoredBinding;
    }>;
    configureTransportBinding: (input: BindingIntentRequest) => Promise<{
        revision: number;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
        binding: Omit<import("./binding-types.js").SourceControlRepositoryBinding, "remotes"> & {
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        };
    }>;
    removeTransportBinding: (input: BindingIntentRequest) => Promise<{
        revision: number;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
        binding: Omit<import("./binding-types.js").SourceControlRepositoryBinding, "remotes"> & {
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        };
    }>;
    configureAuxiliaryBinding: (input: BindingIntentRequest) => Promise<{
        revision: number;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
        binding: Omit<import("./binding-types.js").SourceControlRepositoryBinding, "remotes"> & {
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        };
    }>;
    mutateProvider: (input: BindingIntentRequest) => Promise<{
        revision: number;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
        binding: Omit<import("./binding-types.js").SourceControlRepositoryBinding, "remotes"> & {
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: import("./binding-types.js").SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<import("./binding-types.js").SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        };
    }>;
    set: (input: Pick<import("./binding-service-contracts.js").BindingIntent, 'directory' | 'expectedRepositoryId' | 'expectedRevision' | 'expectedConfigRevision' | 'binding'>) => Promise<{
        revision: number;
        binding: import("./binding-contract.js").StoredBinding;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
    }>;
    resetRepositoryBinding: (input: BindingIntentRequest) => Promise<{
        revision: number;
        binding: null;
        repository: {
            supported: boolean;
            repositoryId: string;
            configRevision: string;
            bare: boolean;
            remotes: {
                name: string;
                fetch: {
                    displayUrl: string;
                    fingerprint: string;
                };
                push: {
                    displayUrl: string;
                    fingerprint: string;
                };
            }[];
        };
    }>;
    accountConnected: (identity: AccountIdentity & {
        credentialRevision: number;
        providerUserId: string;
    }) => Promise<{
        revision: number;
        binding: import("./binding-contract.js").StoredBinding | null;
    }[]>;
    accountUnavailable: (identity: import("./binding-service-contracts.js").AccountIdentityRequest) => Promise<{
        revision: number;
        binding: import("./binding-contract.js").StoredBinding | null;
    }[]>;
    backfillConnectedIdentities: () => Promise<void>;
    registerExtensionProvider: ({ descriptor, guest }: Parameters<({ descriptor, guest }: {
        descriptor: ProviderDescriptor & {
            extension: NonNullable<ProviderDescriptor['extension']>;
        };
        guest: Pick<import("../guests/contracts.js").GuestRecord, "capabilityGrants" | "id" | "name" | "packageRoot"> & {
            service: ServiceContribution;
        };
    }) => void>[0]) => void;
    unregisterExtensionProvider: (id: ProviderId) => void;
    readChangeRequestPatch: ({ context, number, sourceRepo, revision }: import("../walkthrough/pull-request.js").ChangeRequestReadInput) => Promise<import("./provider-contract.js").Json>;
    readChangeRequestFile: ({ context, number, sourceRepo, path, previousPath, status, revision, binary }: import("../walkthrough/pull-request.js").ChangeRequestFileInput) => Promise<import("./provider-contract.js").Json>;
    readLiveSummaries: ({ provider, instance, accountId, refs, issueRefs, discussionRefs, details }: {
        provider: string;
        instance: string | undefined;
        accountId: string | null;
        refs: import("../tracked-items/contracts.js").PullThreadRef[];
        issueRefs: import("../tracked-items/contracts.js").ThreadRef[];
        discussionRefs: import("../tracked-items/contracts.js").ThreadRef[];
        details: boolean;
    }) => Promise<import("../tracked-items/contracts.js").LiveSummariesResult>;
    resolveChangeRequestSource: (input: import("../git/network-execution-contracts.js").SourceRequest) => Promise<any>;
    invalidateBranchStatus: ({ directory, branch }: {
        directory: string;
        branch: string;
    }) => void;
    resolveChangeRequestWorktreeSource: ({ directory, number }: {
        directory: string;
        number: number;
    }) => Promise<{
        headBranch: string;
        sourceRequest: {
            context: import("./provider-contract.js").ProviderReadContext;
            project: {
                id: string;
                owner: string;
                name: string;
            };
            number: number;
            expectedHeadSha: string;
            requestedRemoteName: string;
        };
    }>;
    readProviderRemote: (directory: string, provider: string, instance: string) => Promise<{
        remote: string;
        sshUrl: string | null;
    } | null>;
}>;
export {};
