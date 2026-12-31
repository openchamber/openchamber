import { type SessionFoldersStore } from '../session-folders/store.js';
import type { ControlInput } from './contracts.js';
export declare const normalizeFolderPath: (value?: string | null) => string | null;
export declare const worktreeFolderMemberId: (directory: string) => string | null;
export interface FolderRef {
    id: string;
    name: string;
}
export interface FolderPlacement {
    scopeKey: string;
    folder: FolderRef | null;
    requestedName?: string;
    explicit: boolean;
}
export interface SessionFolderActionsDependencies {
    store: SessionFoldersStore;
    resolveProjectPath: (directory: string) => Promise<string>;
    resolveProjectById: (projectId: string) => Promise<string>;
    resolveSessionDirectory: (sessionId: string) => Promise<string | null>;
    chatsRoot?: string | null | undefined;
    chatRoots?: readonly string[] | undefined;
    resolveWorktreeRoot?: ((directory: string) => Promise<string | null>) | undefined;
    createId?: (() => string) | undefined;
}
export type FolderTarget = {
    kind: 'worktree';
    memberId: string;
    directory: string;
} | {
    kind: 'session';
    memberId: string;
    sessionId: string;
};
interface CreatedSessionRecord {
    sessionId: string;
    directory?: string | undefined;
    worktree?: object | undefined;
}
interface MovedWorktreeRecord {
    worktree?: {
        path?: string | undefined;
    } | undefined;
}
export declare const createSessionFolderActions: (dependencies: SessionFolderActionsDependencies) => {
    execute: (action: 'folder.list' | 'folder.create' | 'folder.move', input: ControlInput, contextDirectory: ControlInput['directory'], contextSessionId?: string) => Promise<{
        scopeKey: string;
        folders: {
            id: string;
            name: string;
            parentId: string | null;
            memberCount: number;
        }[];
        currentFolder: FolderRef | null;
    }> | Promise<{
        folder: {
            id: string;
            name: string;
            parentId: string | null;
        };
        created: boolean;
        scopeKey: string;
    }> | Promise<{
        scopeKey: string;
        target: FolderTarget;
        folder: FolderRef | null;
        moved: boolean;
    }>;
    createWithFolder: <Result extends CreatedSessionRecord>(params: {
        input: ControlInput;
        contextDirectory: ControlInput['directory'];
        contextSessionId?: string | undefined;
        ownWork: boolean;
        create: () => Promise<Result>;
    }) => Promise<Result & {
        folder?: FolderRef;
        folderError?: string;
    }>;
    moveWithFolder: <Result extends MovedWorktreeRecord>(params: {
        input: ControlInput;
        sessionId: string;
        callerSessionId?: string | undefined;
        directory: string | null;
        contextDirectory: ControlInput['directory'];
        move: () => Promise<Result>;
    }) => Promise<Result & {
        folder?: FolderRef;
        folderError?: string;
    }>;
};
export {};
