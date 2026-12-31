import type { ControlErrorStash } from '../openchamber-control/error.js';
import type { createWorktreeBootstrapStore } from '../git/worktree-bootstrap-storage.js';
import type { stashPush as stashPushDefault, stashApply as stashApplyDefault, stashDrop as stashDropDefault } from '../git/service.js';
import type { createFeatureRoutesRuntime } from '../server-frame/feature-routes-runtime.js';
import type { WorktreeSetup } from '../projects/contracts.js';
import type { StartDirectoryResult } from './worktree-start-directory.js';
export interface MoveWorktreeInput {
    sessionId?: unknown;
    directory?: unknown;
    name?: unknown;
    branchName?: unknown;
    startRef?: unknown;
    existingBranch?: unknown;
    carry?: unknown;
}
export interface SessionMoveWorktree {
    name: string;
    branch: string;
    path: string;
}
interface WorktreeCreateInput {
    mode: 'new' | 'existing';
    name: string;
    branchName?: string;
    startRef?: string;
    existingBranch?: string;
    setUpstream?: boolean;
    startCommand?: string;
    createCommand?: string;
}
type BootstrapStore = ReturnType<typeof createWorktreeBootstrapStore>;
type HydrateCheckout = ReturnType<typeof createFeatureRoutesRuntime>['hydrateBoundCheckout'];
type MoveWorktreeSetup = Pick<WorktreeSetup, 'startCommand' | 'untrustedSkipped'> & {
    createCommand?: string;
};
interface WorktreeMoverDependencies {
    createWorktree: (directory: string, input: WorktreeCreateInput, options: {
        bootstrapStore: BootstrapStore;
        hydrateCheckout: (input: {
            directory: string;
            parentRemoteName: string;
        }) => ReturnType<HydrateCheckout>;
    }) => Promise<SessionMoveWorktree>;
    waitForWorktreeReady: (directory: string) => Promise<{
        setupStillRunning: boolean;
    }>;
    resolveStartDirectory: (input: {
        sourceDirectory: string;
        worktreeRoot: string;
    }) => Promise<StartDirectoryResult>;
    hydrateCheckout: HydrateCheckout;
    bootstrapStore: BootstrapStore;
    stashPush: (directory: string, options: {
        message: string;
        paths: string[];
    }) => ReturnType<typeof stashPushDefault>;
    getPathsWithoutChanges: (directory: string, paths: string[]) => Promise<string[]>;
    stashApply: (directory: string, options: {
        ref: string;
    }) => ReturnType<typeof stashApplyDefault>;
    stashDrop: (directory: string, options: {
        ref: string;
    }) => ReturnType<typeof stashDropDefault>;
    listStashes: (directory: string) => Promise<ControlErrorStash[]>;
    getBranches: (directory: string, options: {
        remote: 'local';
    }) => Promise<{
        all: string[];
        defaultBranches: Record<string, string>;
    }>;
    resolvePrimaryWorktreeRoot: (directory: string) => Promise<{
        root: string;
    }>;
    moveSession: (sessionId: string, directory: string) => Promise<void>;
    resolveWorktreeSetup?: (sourceDirectory: string) => Promise<MoveWorktreeSetup>;
    warn?: (message: string, cause: unknown) => void;
}
export interface MoveWorktreeResult {
    sessionId: string;
    directory: string;
    previousDirectory: string;
    worktree: SessionMoveWorktree & {
        existingBranch?: string;
        startRef?: string | null;
    };
    changesMoved: boolean;
    carried: string[];
    stashNotDropped?: string;
    startDirectoryFallback?: Exclude<StartDirectoryResult['fallback'], null>;
    untrustedSetupCommandsSkipped?: string[];
}
export declare const createSessionWorktreeMover: (dependencies: WorktreeMoverDependencies) => {
    move: (input: MoveWorktreeInput) => Promise<MoveWorktreeResult>;
    resolveDefaultStartRef: (root: string) => Promise<string>;
};
export {};
