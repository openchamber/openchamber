import type { createWorktreeBootstrapStore } from '../git/worktree-bootstrap-storage.js';
import type { deleteBranch, isGitRepository, removeWorktree } from '../git/service.js';
export interface ScheduledWorktree {
    directory: string;
    branch: string | null;
    name: string | null;
}
export interface CreateScheduledWorktreeInput {
    projectDirectory: string;
    baseBranch?: string | undefined;
}
export interface RemoveScheduledWorktreeInput {
    projectDirectory: string;
    worktreeDirectory: string;
    deleteLocalBranch?: boolean;
    branch?: string | null;
    removeDirectory?: boolean;
}
export interface ScheduledWorktreeBridge {
    create: ((input: CreateScheduledWorktreeInput) => Promise<ScheduledWorktree>) | null;
    remove: (input: RemoveScheduledWorktreeInput) => Promise<void>;
    isGitRepository: (directory: string) => boolean | Promise<boolean>;
}
interface WorktreeBridgeDependencies {
    createWorktree?: ((directory: string, input: WorktreeCreationInput) => Promise<{
        path: string;
        branch?: string | null;
        name?: string | null;
    }>) | null;
    createWorktreeInstanceDisposer?: ((dependencies: {
        buildOpenCodeUrl: WorktreeBridgeDependencies['buildOpenCodeUrl'];
        getOpenCodeAuthHeaders: WorktreeBridgeDependencies['getOpenCodeAuthHeaders'];
    }) => (directory: string) => Promise<void>) | null;
    removeWorktree: typeof removeWorktree;
    deleteBranch: typeof deleteBranch;
    isGitRepository: typeof isGitRepository;
    buildOpenCodeUrl: (pathname: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    bootstrapStore: ReturnType<typeof createWorktreeBootstrapStore> | undefined;
}
interface WorktreeCreationInput {
    mode: 'new';
    startRef?: string;
}
export declare const createUnregisteredScheduledWorktreeBridge: () => ScheduledWorktreeBridge;
export declare const fillScheduledWorktreeBridge: (bridge: Partial<ScheduledWorktreeBridge> | null | undefined, dependencies: WorktreeBridgeDependencies) => Partial<ScheduledWorktreeBridge> | null | undefined;
export {};
