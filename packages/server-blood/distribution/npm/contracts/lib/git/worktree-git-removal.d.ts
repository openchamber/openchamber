import { type RunGit } from './worktree-submodule-work.js';
export declare const WORKTREE_BUSY_RETRY_DELAYS_MS: number[];
export declare const WORKTREE_BUSY_MESSAGE = "The worktree folder is still in use by another process (a running session, terminal or editor). Stop it and try again.";
export declare const isWorktreeBusyError: <Text>(text: Text) => boolean;
interface Dependencies {
    runGit: RunGit;
    assertReachable: (primaryWorktree: string, worktreePath: string) => Promise<void>;
    isRegistered: (primaryWorktree: string, targetCanonical: string) => Promise<boolean>;
}
export declare const createGitWorktreeRemoval: ({ runGit, assertReachable, isRegistered }: Dependencies) => (primaryWorktree: string, worktreePath: string, targetCanonical: string, releaseInstance: () => Promise<void>, keepUncommittedChanges: boolean | undefined) => Promise<boolean>;
export {};
