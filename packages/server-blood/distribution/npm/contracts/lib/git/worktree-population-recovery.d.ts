import type { CheckoutObjectsInput } from './checkout-objects.js';
import type { BootstrapStore, GitCommandOptions, GitCommandResult, WorktreeBootstrapState } from './service-contracts.js';
type WorktreeObjectTransfer = (input: Omit<CheckoutObjectsInput, 'repositoryAuthority'>) => Promise<{
    state: string;
    error?: {
        code: string;
    };
}>;
export declare function configureWorktreeObjectTransfer(transfer: WorktreeObjectTransfer | null): void;
type ProjectWorktreeSetupCheck = (primaryDirectory: string) => Promise<boolean>;
export declare function configureProjectWorktreeSetupCheck(check: ProjectWorktreeSetupCheck | null): void;
export declare const createProjectWorktreeSetupCheck: ({ listProjects, readProjectSetup, }: {
    listProjects: () => Promise<readonly {
        id: string;
        path: string;
    }[]>;
    readProjectSetup: (projectId: string) => Promise<{
        setupWorktree: readonly string[];
        personal: {
            setupWorktree: readonly string[];
        };
    }>;
}) => ProjectWorktreeSetupCheck;
export declare const WORKTREE_POPULATE_CONFIG_ARGS: string[];
export interface WorktreeGitDeps {
    buildGitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
    runGitCommand: (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;
}
export interface WorktreeCheckoutInspectionDeps extends Pick<WorktreeGitDeps, 'buildGitEnv' | 'runGitCommand'> {
    toCanonicalBootstrapStateKey: (directory: string) => Promise<string>;
    gitProbeTimeoutMs: number;
}
export interface WorktreeRecoveryDeps extends WorktreeCheckoutInspectionDeps {
    worktreeBootstrapState: Map<string, WorktreeBootstrapState>;
    hasActiveWorktreeBootstrap: (directory: string) => Promise<boolean>;
    isRolledBackAttemptFailure: (state: WorktreeBootstrapState | undefined) => boolean;
    createReadyState: () => WorktreeBootstrapState;
    disposeInstance?: ((directory: string) => Promise<void>) | undefined;
    hasPendingWorktreeSetup?: ((directory: string) => Promise<boolean>) | undefined;
}
export declare const buildWorktreeNoNetworkEnv: (directory: string, buildGitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>) => Promise<NodeJS.ProcessEnv>;
export declare const acquireMissingWorktreeObjects: (directory: string, deps: WorktreeGitDeps) => Promise<void>;
export declare const recordCheckoutFailure: (directory: string, failedAt: number, hasSetupCommands: boolean) => Promise<void>;
export declare const inspectWorktreeCheckoutPhase: (directory: string, deps: WorktreeCheckoutInspectionDeps) => Promise<"directory-created" | "git-ready">;
export declare const recoverRepairedWorktreeFailure: (key: string, current: WorktreeBootstrapState, bootstrapStore: BootstrapStore | undefined, deps: WorktreeRecoveryDeps) => Promise<WorktreeBootstrapState>;
export {};
