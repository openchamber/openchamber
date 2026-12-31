import type { CheckoutHydrationFailure } from './network-execution-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { CloneInternal, ExistingInternal, ExistingTarget, ForceWithLease, HydrationRequirement, HydrationTransfer, NetworkRuntimeIdentity, PlannerOptions, TransportAuthority, TransportMode, SyncInternalTarget } from './network-plan-contracts.js';
export declare const isChangeReviewRemote: (authority: Pick<TransportAuthority, 'primaryOf'> | null | undefined, providers?: Readonly<{
    get: (id: import("../source-control/provider-id.js").ProviderId) => import("../source-control/provider-contract.js").ProviderDescriptor | null;
    has: (id: import("../source-control/provider-id.js").ProviderId) => boolean;
    list: () => readonly import("../source-control/provider-contract.js").ProviderDescriptor[];
    attachExtension: (descriptor: import("../source-control/provider-contract.js").ProviderDescriptor) => void;
    detachExtension: (id: import("../source-control/provider-id.js").ProviderId) => boolean;
}>) => boolean;
declare const publicTransport: (mode: TransportMode) => {
    mode: "anonymous";
    verification: {
        status: string;
        method?: undefined;
        reason?: undefined;
    };
} | {
    mode: "managed";
    verification: {
        status: string;
        method: string;
        reason?: undefined;
    };
} | {
    mode: "system";
    verification: {
        method?: undefined;
        status: string;
        reason: string;
    };
};
export declare function createNetworkOperationPlanner({ validateGitTransportContext, validateManagedSshCredential, resolveSourceControlAccount, sourceControlProviders, listConfirmedHttpOrigins, contributorProvenance, resolveRef, resolveSymbolicRef, resolveRemoteFetchMapping, checkBranchName, inspectCheckoutHydration, runtimeIdentity, idFactory, fsImpl, pathImpl, }?: PlannerOptions): {
    planNetworkOperation: (input: JsonValue) => Promise<Readonly<{
        internalPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: ExistingTarget;
            completedSteps: never[];
            state: string;
        } & ExistingInternal & {
            rawEndpoint?: string;
        };
        publicPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: ExistingTarget;
            completedSteps: never[];
            state: string;
        };
    }> | Readonly<{
        internalPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                repositoryId: string;
                bindingRevision: number;
                configRevision: string;
                fetch: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                    sourceRef: string;
                    destinationRef: string;
                };
                pull: {
                    destinationRef: string;
                };
                push: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                } & {
                    sourceRef: string;
                    destinationRef: string;
                    forceWithLease?: ForceWithLease;
                };
            };
            completedSteps: never[];
            state: string;
        } & {
            directory: string;
            destinationSha: string;
            fetch: Omit<ExistingInternal, "endpointKind"> & {
                target: SyncInternalTarget;
                endpointKind: 'fetch' | 'push';
                rawEndpoint: string;
            };
            push: Omit<ExistingInternal, "endpointKind"> & {
                target: SyncInternalTarget;
                endpointKind: 'fetch' | 'push';
                rawEndpoint: string;
            };
        } & {
            rawEndpoint?: string;
        };
        publicPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                repositoryId: string;
                bindingRevision: number;
                configRevision: string;
                fetch: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                    sourceRef: string;
                    destinationRef: string;
                };
                pull: {
                    destinationRef: string;
                };
                push: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                } & {
                    sourceRef: string;
                    destinationRef: string;
                    forceWithLease?: ForceWithLease;
                };
            };
            completedSteps: never[];
            state: string;
        };
    }> | Readonly<{
        internalPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                remote: {
                    displayUrl: string;
                    fingerprint: string;
                };
                destination: {
                    displayName: string;
                    fingerprint: string;
                };
            };
            completedSteps: never[];
            state: string;
        } & CloneInternal & {
            rawEndpoint?: string;
        };
        publicPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                remote: {
                    displayUrl: string;
                    fingerprint: string;
                };
                destination: {
                    displayName: string;
                    fingerprint: string;
                };
            };
            completedSteps: never[];
            state: string;
        };
    }> | Readonly<{
        internalPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                repositoryId: string;
                bindingRevision: number;
                configRevision: string;
                remote: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                };
                requirements: {
                    kind: "lfs" | "submodule";
                    path: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                }[];
            };
            completedSteps: never[];
            state: string;
        } & ExistingInternal & {
            expectedHeadSha: string;
            plannedRequirements: HydrationRequirement[];
            plannedTransfers: HydrationTransfer[];
            plannedSourceRequired: boolean;
            parentEndpoint: string;
            parentRemoteName: string;
            repositoryAuthority: {
                directory: string;
                repositoryId: string;
                bindingRevision: number;
                configRevision: string;
            };
            preparedHydrationFailure?: CheckoutHydrationFailure;
        } & {
            rawEndpoint?: string;
        };
        publicPlan: {
            operationId: string;
            runtimeIdentity: NetworkRuntimeIdentity;
            transport: {
                mode: "anonymous";
                verification: {
                    status: string;
                    method?: undefined;
                    reason?: undefined;
                };
            } | {
                mode: "managed";
                verification: {
                    status: string;
                    method: string;
                    reason?: undefined;
                };
            } | {
                mode: "system";
                verification: {
                    method?: undefined;
                    status: string;
                    reason: string;
                };
            } | {
                fetch: ReturnType<typeof publicTransport>;
                push: ReturnType<typeof publicTransport>;
            };
            target: {
                operation: string;
                repositoryId: string;
                bindingRevision: number;
                configRevision: string;
                remote: {
                    name: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                };
                requirements: {
                    kind: "lfs" | "submodule";
                    path: string;
                    endpoint: {
                        displayUrl: string;
                        fingerprint: string;
                    };
                }[];
            };
            completedSteps: never[];
            state: string;
        };
    }>>;
    issueContributorDestination: (input: JsonValue) => Promise<Readonly<{
        selectionId: string;
        provenanceRevision: number;
        sourceSha: string;
        expiresInMs: number;
    }>>;
};
export {};
