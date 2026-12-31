import type { createRemoteProvisioning } from './remote-provisioning.js';
import type { BootstrapStore, GitCommandResult, WorktreeBootstrapState, WorktreeBootstrapTask, WorktreeCreateInput, WorktreeCreateResult, WorktreeEntry, WorktreeProjectContext, WorktreeServerOptions } from './service-contracts.js';
interface WorktreeResumeDependencies extends Pick<ReturnType<typeof createRemoteProvisioning>, 'networkRemoteName' | 'withRemoteProvisioningQueue' | 'ensureRemoteWithUrlUnlocked'> {
    runGitCommand(cwd: string, args: string[]): Promise<GitCommandResult>;
    runGitCommandOrThrow(cwd: string, args: string[], fallbackMessage?: string): Promise<GitCommandResult>;
    findBranchInUse(primaryWorktree: string, localBranch: string): Promise<WorktreeEntry | null>;
    readFailedWorktreeSetup(primaryWorktree: string, directory: string, bootstrapStore?: BootstrapStore): Promise<WorktreeBootstrapState | null>;
    startWorktreeBootstrap(task: WorktreeBootstrapTask): Promise<WorktreeBootstrapState>;
    normalizeGitOutputPath(value: string): string;
    checkPathExists(value: string): Promise<boolean>;
}
export declare const contributorProvenanceResult: (revision: number) => NonNullable<WorktreeCreateResult['provenance']>;
export declare const createWorktreeResume: ({ networkRemoteName, withRemoteProvisioningQueue, ensureRemoteWithUrlUnlocked, runGitCommand, runGitCommandOrThrow, findBranchInUse, readFailedWorktreeSetup, startWorktreeBootstrap, normalizeGitOutputPath, checkPathExists, }: WorktreeResumeDependencies) => {
    resumeFailedChangeRequestWorktree: (context: WorktreeProjectContext, input: WorktreeCreateInput, serverOptions: WorktreeServerOptions) => Promise<WorktreeCreateResult | null>;
};
export {};
