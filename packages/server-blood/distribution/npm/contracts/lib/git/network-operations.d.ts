import { type CheckoutObjectsInput } from './checkout-objects.js';
import type { JsonValue } from '../shared/json-values.js';
import type { HydrationRequirement, HydrationTransfer } from './network-plan-contracts.js';
import type { CheckoutTrustInput, ContributorTransferSource, HydrationInput, NetworkOperationsOptions, SourceRequest, TrustedDirectoriesOptions } from './network-execution-contracts.js';
export declare const createTrustedDirectoriesConfig: ({ gitBinary, inheritedEnv, spawnImpl, fsImpl, pathImpl, tmpdir, }?: TrustedDirectoriesOptions) => () => Promise<string | null>;
export declare function createNetworkOperations({ validateGitTransportContext, validateManagedSshCredential, resolveSourceControlAccount, sourceControlProviders, listConfirmedHttpOrigins, contributorProvenance, resolveRef, resolveSymbolicRef, resolveRemoteFetchMapping, credentialResolver, runtimeIdentity, credentialBroker, spawnImpl, fsImpl, pathImpl, gitBinary, inheritedEnv, platform, timeoutMs, validateGitIdentity, resolveGitIdentity, applyGitIdentity, bindClonedRepository, inspectMergeState, enumerateManagedConfigKeys, resolveChangeRequestSource, validateGitAuxiliaryContext, idFactory, auditStore, operationStore, onCheckoutHydrated, trustedDirectoriesConfig, }?: NetworkOperationsOptions): Readonly<{
    plan: (request: JsonValue) => Promise<import("./network-operation-registry.js").RegistrySnapshot>;
    issueContributorDestination: (input: JsonValue) => Promise<Readonly<{
        selectionId: string;
        provenanceRevision: number;
        sourceSha: string;
        expiresInMs: number;
    }>>;
    transferContributorHead({ directory, sourceRequest, source, credentialId, destinationRef }: {
        directory: string;
        sourceRequest: SourceRequest;
        source: ContributorTransferSource;
        credentialId: string;
        destinationRef: string;
    }): Promise<any>;
    decideCheckoutTrust({ directory, repositoryId, digest, decision, inspect, headSha, nullRef }: CheckoutTrustInput): Promise<any>;
    transferCheckoutObjects(input: CheckoutObjectsInput): Promise<any>;
    execute: (operationId: string, deadline?: number) => any;
    cloneRepository({ remoteUrl, destinationPath, gitIdentityId, unverifiedConfirmed }: {
        remoteUrl: string;
        destinationPath: string;
        gitIdentityId?: string | undefined;
        unverifiedConfirmed?: boolean;
    }): Promise<any>;
    hydrateBoundCheckout({ directory, parentRemoteName, parentEndpoint, repositoryAuthority }: HydrationInput): Promise<any>;
    inspectCheckoutHydration: ({ directory, parentEndpoint, parentRemoteName }: HydrationInput) => Promise<{
        headSha: string;
        requirements: HydrationRequirement[];
    }>;
    inspectCheckoutAuxiliary: ({ kind, path, ...input }: HydrationInput & Pick<HydrationTransfer, 'kind' | 'path'>) => Promise<HydrationRequirement | null>;
    get: (operationId: string) => Promise<import("./network-operation-registry.js").RegistrySnapshot> | import("./network-operation-registry.js").RegistrySnapshot;
    cancel(operationId: string): Promise<import("./network-operation-registry.js").RegistrySnapshot> | import("./network-operation-registry.js").RegistrySnapshot;
}>;
