import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import type { Application, Request, Response } from '../shared/http-contracts.js';
type WorkspaceTarget = {
    ok: true;
    base: string;
    resolved: string;
} | {
    ok: false;
    error: string;
};
type TextFileRouteDependencies = {
    fsPromises: typeof nodeFsPromises;
    path: typeof nodePath;
    os: {
        homedir: () => string;
    };
    resolveWorkspaceTarget: (req: Request, targetPath: string) => Promise<WorkspaceTarget>;
    isOsPermissionError: (error: unknown) => error is {
        code: 'EACCES' | 'EPERM';
    };
    sendOsPermissionDenied: (res: Response, message: string) => Response;
};
export declare const registerTextFileRoutes: (app: Application, { fsPromises, path, os, resolveWorkspaceTarget, isOsPermissionError, sendOsPermissionDenied, }: TextFileRouteDependencies) => void;
export {};
