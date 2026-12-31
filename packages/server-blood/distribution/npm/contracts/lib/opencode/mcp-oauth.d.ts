import type { Request, Response as HttpResponse, Application } from '../shared/http-contracts.js';
import type { McpEntity, McpOAuth } from './config-v2.js';
type DirectoryRequest = ReturnType<typeof directoryRequest>;
type McpConfigEntry = McpEntity & {
    name: string;
};
export interface McpOAuthDependencies {
    storePath: string;
    buildOpenCodeUrl: (path: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    resolveProjectDirectory: (request: DirectoryRequest) => Promise<{
        directory?: string | null;
        error?: string | null;
    }>;
    getMcpConfig: (name: string, directory: string | null) => McpConfigEntry | null;
    listMcpConfigs: (directory: string | null) => McpConfigEntry[];
    updateMcpConfig: (name: string, updates: {
        oauth: Omit<McpOAuth, 'callback_port'> & {
            callback_port: number | undefined;
        };
    }, directory: string | null) => void;
    allocatePort?: (ports: Set<number | undefined>) => Promise<number>;
    isPortFree?: (port: number | undefined) => Promise<boolean>;
    configPickupTimeoutMs?: number;
    configPickupRetryMs?: number;
}
export interface McpOAuthBodyReader {
    readBody: (request: Request, response: HttpResponse) => Promise<Request['body']>;
}
export declare const isSameMachineUrl: (url: string, addresses?: string[]) => boolean;
declare const directoryRequest: (directory: string | string[] | null) => {
    get: (name: string) => string | string[] | null;
    query: {};
};
export declare const createMcpOAuthSignIn: ({ storePath, buildOpenCodeUrl, getOpenCodeAuthHeaders, resolveProjectDirectory, getMcpConfig, listMcpConfigs, updateMcpConfig, allocatePort, isPortFree, configPickupTimeoutMs, configPickupRetryMs, }: McpOAuthDependencies) => {
    registerCallbackRoute: (app: Application) => void;
    registerStartRoutes: (app: Application, { readBody }: McpOAuthBodyReader) => void;
};
export {};
