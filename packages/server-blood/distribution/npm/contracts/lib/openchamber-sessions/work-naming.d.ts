import type { setLinkedTaskTitle } from '../git/task-title-session.js';
import type { SessionInfo } from '@opencode/client';
interface WorkNameInput {
    sessionId: string | null;
    title: unknown;
    branch?: unknown;
}
interface NamingSession {
    parentID?: string;
    id: string;
    metadata?: SessionInfo['metadata'];
    location?: {
        directory?: string;
    };
    directory?: string;
    title?: string;
}
export declare const linkedWorktreeOf: (directory: string, checkouts: {
    path: string;
}[]) => string | null;
interface WorkNamingDependencies {
    getSession: (sessionID: string) => Promise<NamingSession | null>;
    renameSession?: ((sessionID: string, title: string) => Promise<void>) | null;
    listWorktrees: (directory: string) => Promise<{
        path: string;
    }[]>;
    setWorktreeTaskTitle: typeof setLinkedTaskTitle;
    readPlaceholderBranch?: (directory: string) => Promise<string | null>;
    renamePlaceholderBranch?: (directory: string, name: string) => Promise<{
        from: string;
        to: string;
    } | null>;
    nameSpaceTask?: (directory: string, title: string) => object | null | Promise<object | null>;
    createError: (message: string, status: number) => Error;
}
export declare const createWorkNamer: ({ getSession, renameSession, listWorktrees, setWorktreeTaskTitle, readPlaceholderBranch, renamePlaceholderBranch, nameSpaceTask, createError, }: WorkNamingDependencies) => {
    name: ({ sessionId, title: rawTitle, branch: rawBranch }: WorkNameInput) => Promise<object>;
    carryToWorktree: ({ sessionId, worktree }: {
        sessionId: string;
        worktree: string;
    }) => Promise<{
        applied: boolean;
        title: string;
        branch: string;
        by: string;
    } | null>;
};
export {};
