import { createGitRedactor } from './redaction.js';
import type { Application } from '../shared/http-contracts.js';
import type { registerSourceControlRoutes } from '../source-control/routes.js';
import type { createBindingService } from '../source-control/binding-service.js';
import type { createContributorProvenanceStore } from './contributor-provenance-storage.js';
import type { createManagedSshInventory } from './credentials.js';
import type { createHttpsCredentialReference } from './credential-resolver.js';
import type { createNetworkOperations } from './network-operations.js';
import type { subscribeWorktreeTopologyChanges } from './service.js';
import type { createWorktreeBootstrapStore } from './worktree-bootstrap-storage.js';
type BindingRoutes = ReturnType<typeof registerSourceControlRoutes>;
export interface GitRouteDependencies {
    networkOperations?: ReturnType<typeof createNetworkOperations>;
    managedSshInventory?: ReturnType<typeof createManagedSshInventory>;
    contributorProvenance?: ReturnType<typeof createContributorProvenanceStore>;
    getSourceControlBinding?: ReturnType<typeof createBindingService>['get'];
    resolveChangeRequestSource?: BindingRoutes['resolveChangeRequestSource'];
    backfillIdentities?: BindingRoutes['backfillConnectedIdentities'];
    createHttpsCredentialReference?: typeof createHttpsCredentialReference;
    resolveSourceControlAccount?: NonNullable<Parameters<typeof createNetworkOperations>[0]>['resolveSourceControlAccount'];
    errorRedactionSecrets?: NonNullable<Parameters<typeof createGitRedactor>[0]>['secrets'];
    worktreeBootstrapStore?: ReturnType<typeof createWorktreeBootstrapStore>;
    emitWorktreeChanged?: Parameters<typeof subscribeWorktreeTopologyChanges>[0];
    buildOpenCodeUrl?: (path: string, prefix?: string | null) => string;
    getOpenCodeAuthHeaders?: () => Record<string, string>;
    onBranchRewritten?: BindingRoutes['invalidateBranchStatus'];
}
type InstanceDisposerDependencies = {
    buildOpenCodeUrl: (path: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
};
export declare const createWorktreeInstanceDisposer: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders }: InstanceDisposerDependencies) => (worktreeDirectory: string) => Promise<void>;
export declare function registerGitRoutes(app: Application, { networkOperations, managedSshInventory, getSourceControlBinding, contributorProvenance, resolveChangeRequestSource, backfillIdentities, createHttpsCredentialReference, resolveSourceControlAccount, errorRedactionSecrets, worktreeBootstrapStore, emitWorktreeChanged, buildOpenCodeUrl, getOpenCodeAuthHeaders, onBranchRewritten, }?: GitRouteDependencies): {
    createWorktree: (directory: string, requestInput: import("./worktree-creation.js").WorktreeCreationInput | null | undefined) => Promise<import("./service-contracts.js").WorktreeCreateResult>;
    createWorktreeInstanceDisposer: typeof createWorktreeInstanceDisposer;
};
export {};
