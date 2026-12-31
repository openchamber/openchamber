import type { SourceControlRepositoryEndpoint, SourceControlRepositoryRemote, SourceControlManagedCredentialPresentation } from './binding-types.js';
import type { AccountIdentity, ReadContextRequest } from './provider-contract.js';
import type { BindingServiceOptions, PlannedRemote, BindingRead, BindingIntent, TransportContextInput, AuxiliaryContextInput, TransportAuthority, AuxiliaryAuthority, CloneBindingInput, BindingMutationTarget, PresentedBinding, BindingIntentRequest, MutationContextBody, AccountIdentityRequest } from './binding-service-contracts.js';
export declare const hostOf: (value: string | null | undefined) => string | null;
export declare function createBindingService({ store, resolveRepository, resolveTransportRepository, readTransportAccount, validateManagedSshCredential, readManagedSshCredentialPresentation, resolveCheckoutAuxiliary, sshHostReaches: reachesInstance, sshHostName: resolveHostName, readProviderSshUrl, }: BindingServiceOptions): {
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
    get: <Directory>(directory: Directory, plannedRemote?: PlannedRemote) => Promise<{
        revision: number;
        binding: PresentedBinding | null;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
    } | {
        revision: number;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
        binding: {
            providers: Array<import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            }>;
            state: 'bound' | 'needs-attention';
            configRevision: string;
            auxiliary: Array<{
                kind: 'submodule' | 'lfs';
                endpoint: SourceControlRepositoryEndpoint;
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string;
                readiness: 'ready' | 'confirmation-required';
            }>;
            repositoryId: string;
            revision: number;
            remotes: (Readonly<SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: import("./provider-id.js").ProviderId;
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
            }> | (SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: import("./provider-id.js").ProviderId;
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
        binding: PresentedBinding | null;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
    } | {
        revision: number;
        repository: import("./binding-types.js").SourceControlRepositoryContext;
        binding: {
            providers: Array<import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            }>;
            state: 'bound' | 'needs-attention';
            configRevision: string;
            auxiliary: Array<{
                kind: 'submodule' | 'lfs';
                endpoint: SourceControlRepositoryEndpoint;
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string;
                readiness: 'ready' | 'confirmation-required';
            }>;
            repositoryId: string;
            revision: number;
            remotes: (Readonly<SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: import("./provider-id.js").ProviderId;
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
            }> | (SourceControlRepositoryRemote & {
                mode: 'managed' | 'system' | 'anonymous';
                credentialId?: string | undefined;
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
                presentation?: {
                    status: 'available';
                    transport: 'https';
                    provider: import("./provider-id.js").ProviderId;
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
    validateReadContext: (input: ReadContextRequest) => Promise<{
        directory: string;
        repositoryId: string;
        provider: string;
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
    }>;
    validateMutationContext: (input: MutationContextBody) => Promise<{
        directory: string;
        repositoryId: string;
        provider: string;
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
        idempotencyKey: string;
        target: BindingMutationTarget;
    }>;
    validateGitTransportContext: (input: TransportContextInput) => Promise<Readonly<TransportAuthority>>;
    validateGitAuxiliaryContext: (input: AuxiliaryContextInput) => Promise<Readonly<AuxiliaryAuthority>>;
    bindClonedRepository: ({ directory, approvedEndpoint, transportMode, credentialId, unverifiedConfirmed, providerAccount, auxiliaryGrants }: CloneBindingInput) => Promise<{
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
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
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
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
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
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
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
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        } & {
            providers: (import("./binding-types.js").SourceControlProviderBinding & {
                readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
                endpoint: SourceControlRepositoryEndpoint | null;
            })[];
            remotes: (Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'managed';
                credentialId: string;
                presentation?: SourceControlManagedCredentialPresentation;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'system';
                credentialId?: never;
            }, "inherited" | "presentation"> | Omit<SourceControlRepositoryRemote & {
                readiness: 'ready' | 'confirmation-required' | 'config-changed';
                inherited?: true;
            } & {
                mode: 'anonymous';
                credentialId?: never;
            }, "inherited" | "presentation">)[];
        };
    }>;
    set: (input: Pick<BindingIntent, 'directory' | 'expectedRepositoryId' | 'expectedRevision' | 'expectedConfigRevision' | 'binding'>) => Promise<{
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
    accountUnavailable: (identity: AccountIdentityRequest) => Promise<{
        revision: number;
        binding: import("./binding-contract.js").StoredBinding | null;
    }[]>;
};
