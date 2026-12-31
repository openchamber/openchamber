import type { SourceControlChangeRequestSource } from '@openchamber/sdk';
import type { BindingRead } from '../source-control/binding-service-contracts.js';
import type { ProviderReadContext } from '../source-control/provider-contract.js';
import type { GitRouteDependencies } from './routes.js';
import type { SourceRequest } from './network-execution-contracts.js';
import type { PlannedRemote, WorktreeCreateInput, WorktreeServerOptions } from './service-contracts.js';
export interface WorktreeCreationInput extends WorktreeCreateInput {
    changeRequestSource?: SourceRequest | null | undefined;
    taskTitle?: unknown;
    generatedBranchName?: unknown;
    generatedBranchPrefix?: unknown;
}
type ResolvedChangeRequestSource = SourceControlChangeRequestSource & {
    context: ProviderReadContext;
    requestedRemoteName: string;
    remoteUrl?: string;
};
type GitLibraries = Pick<typeof import('./index.js'), 'getRepositoryRemoteUrls' | 'validateWorktreeCreate' | 'createWorktree' | 'markGeneratedBranchName' | 'seedBranchTaskTitle'>;
type OptionalDependency<Key extends keyof GitRouteDependencies> = GitRouteDependencies[Key];
interface WorktreeCreationOptions {
    getGitLibraries(): Promise<GitLibraries>;
    networkOperations: OptionalDependency<'networkOperations'>;
    getSourceControlBinding: ((directory: string, plannedRemote?: PlannedRemote) => Promise<BindingRead>) | undefined;
    contributorProvenance: OptionalDependency<'contributorProvenance'>;
    resolveChangeRequestSource: ((input: SourceRequest) => Promise<ResolvedChangeRequestSource>) | undefined;
    createHttpsCredentialReference: OptionalDependency<'createHttpsCredentialReference'>;
    resolveSourceControlAccount: OptionalDependency<'resolveSourceControlAccount'>;
    worktreeBootstrapStore: OptionalDependency<'worktreeBootstrapStore'>;
    disposeInstance?: WorktreeServerOptions['disposeInstance'];
}
export declare class WorktreeCreationError extends Error {
    status: number;
    code: string | undefined;
    remoteName?: unknown;
    constructor(message: string, status: number, code?: string, details?: {
        remoteName?: unknown;
    });
}
export declare const hasClientContributorAuthority: (body: WorktreeCreationInput | null | undefined) => boolean | null | undefined;
export declare const createWorktreeCreation: ({ getGitLibraries, networkOperations, getSourceControlBinding, contributorProvenance, resolveChangeRequestSource, createHttpsCredentialReference, resolveSourceControlAccount, worktreeBootstrapStore, disposeInstance, }: WorktreeCreationOptions) => {
    validationInput: (directory: string, input: WorktreeCreationInput) => Promise<WorktreeCreationInput>;
    create: (directory: string, requestInput: WorktreeCreationInput | null | undefined) => Promise<import("./service-contracts.js").WorktreeCreateResult>;
};
export {};
