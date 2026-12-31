import type { Application, RequestHandler } from '../shared/http-contracts.js';
export declare const FREE_PORT_PATH = "/api/system/free-port";
export interface FreePortRouteDependencies {
    app: Application;
    requireAuth: RequestHandler;
}
export declare const registerFreePortRoute: ({ app, requireAuth }: FreePortRouteDependencies) => void;
