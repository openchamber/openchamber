import type { IncomingMessage } from 'node:http';
import type { EnvironmentStore } from './store.js';
import type { EnvironmentRuntime } from './runtime.js';
import type { Query, Response } from '../shared/http-contracts.js';
import type { ClaudeSignIn } from './claude-sign-in.js';
type ProjectView = ReturnType<EnvironmentStore['describeProject']> & {
    status: ReturnType<EnvironmentRuntime['projectStatus']>;
};
type SecretAccess = {
    canSaveSecrets: boolean;
};
type EnvironmentResponseBody = (ReturnType<EnvironmentStore['describeUser']> & SecretAccess) | (ProjectView & SecretAccess) | ClaudeSignIn | {
    error: string;
    code?: string;
};
type EnvironmentResponse = Response<EnvironmentResponseBody>;
type EnvironmentRequest = Pick<IncomingMessage, 'headers' | 'socket'> & {
    params: {
        projectId: string;
    };
    query: Query;
    body: unknown;
};
type EnvironmentHandler = (req: EnvironmentRequest, res: EnvironmentResponse) => EnvironmentResponse | undefined | Promise<EnvironmentResponse | undefined>;
export interface EnvironmentRouteApp {
    get: (path: string, handler: EnvironmentHandler) => void;
    put: (path: string, handler: EnvironmentHandler) => void;
    post: (path: string, handler: EnvironmentHandler) => void;
}
export declare const registerEnvironmentRoutes: (app: EnvironmentRouteApp, { store, runtime, listProjects, readClaudeConfigDir, onClaudeConfigChanged, isManagedOpenCode, openCodeSharesFilesystem }: {
    store: EnvironmentStore;
    runtime: Pick<EnvironmentRuntime, 'projectStatus' | 'invalidateProject' | 'reloadProject'>;
    listProjects: () => Promise<{
        id: string;
        path: string;
    }[]>;
    readClaudeConfigDir?: () => string | undefined;
    onClaudeConfigChanged?: () => void;
    isManagedOpenCode: () => boolean;
    openCodeSharesFilesystem: () => boolean;
}) => void;
export {};
