import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import { type UntrackedFolders } from './reverted-folders.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';
type WorkspaceTarget = {
    ok: true;
    base: string;
    resolved: string;
} | {
    ok: false;
    error: string;
};
export type RemovalRouteDependencies = {
    fsPromises: typeof nodeFsPromises;
    path: typeof nodePath;
    os: {
        homedir: () => string;
    };
    chatsRoots: string[];
    resolveWorkspaceTarget: (req: Request, targetPath: string) => Promise<WorkspaceTarget>;
    resolveProjectDirectory: (req: Request) => Promise<{
        directory: string | null;
        requestedDirectory?: string | null;
        error?: string | null;
    }>;
    isOsPermissionError: (error: unknown) => error is {
        code: 'EACCES' | 'EPERM';
    };
    sendOsPermissionDenied: (res: Response, message: string) => Response;
    openCodeSharesFilesystem: () => boolean;
    listUntrackedFolders: (directory: string) => Promise<UntrackedFolders>;
};
export declare const registerRemovalRoutes: (app: Application, { fsPromises, path, os, chatsRoots, resolveWorkspaceTarget, resolveProjectDirectory, isOsPermissionError, sendOsPermissionDenied, openCodeSharesFilesystem, listUntrackedFolders, }: RemovalRouteDependencies) => void;
export {};
