import type { Server } from 'node:http';
import { registerNotificationEmitRoutes } from '../notifications/emit-route.js';
import type { AuthAndAccessDependencies, CommonRequestDependencies, ServerStatusDependencies, registerAuthAndAccessRoutes, registerCommonRequestMiddleware, registerServerStatusRoutes } from './core-routes.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { createAgentToolRuntime } from '../agent-tool/runtime.js';
import type { createLimitFailoverRuntime } from '../limit-failover/runtime.js';
import type { registerNotificationRoutes } from '../notifications/routes.js';
import type { OpenChamberRouteDependencies, registerOpenChamberRoutes } from '../self-update/openchamber-routes.js';
import { type UpdateShellSource } from '../self-update/shells.js';
import type { SayTtsCapability } from '../tts/capability-runtime.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { AccountLogin } from '../openchamber-account/server.js';
type AgentTool = Pick<ReturnType<typeof createAgentToolRuntime>, 'authorizeRequest' | 'registerRoutes'>;
type Notifications = Parameters<typeof registerNotificationRoutes>[1];
type SessionSnapshots = Pick<Notifications, 'getSessionActivitySnapshot' | 'getSessionStateSnapshot' | 'getPendingBlockingRequestsSnapshot' | 'getSessionContextSnapshot' | 'isRemoteSession' | 'remoteOriginOf'>;
type SayTtsDependencies = {
    sayTTSCapability: Promise<SayTtsCapability>;
};
interface BootstrapDependencies {
    createUiAuth: typeof createUiAuth;
    registerServerStatusRoutes: typeof registerServerStatusRoutes;
    registerCommonRequestMiddleware: typeof registerCommonRequestMiddleware;
    registerAuthAndAccessRoutes: typeof registerAuthAndAccessRoutes;
    registerTtsRoutes: (app: Application, dependencies: SayTtsDependencies) => void;
    registerNotificationRoutes: typeof registerNotificationRoutes;
    registerOpenChamberRoutes: typeof registerOpenChamberRoutes;
    registerAgentToolRoutes?: (app: Application, dependencies: {
        express: ExpressFactory;
        agentToolRuntime: AgentTool;
    }) => void;
    express: ExpressFactory;
}
type BaseRoutesOptions = Required<Omit<ServerStatusDependencies, 'express' | 'uiAuthController' | 'tunnelAuthController'>> & Required<Omit<AuthAndAccessDependencies, 'express' | 'uiAuthController' | 'clientRevoker' | 'verifyAccountGrant'>> & Pick<AuthAndAccessDependencies, 'clientRevoker' | 'verifyAccountGrant'> & Required<Omit<CommonRequestDependencies, 'express' | 'authenticateBearerToken'>> & Required<Omit<Notifications, 'uiAuthController' | keyof SessionSnapshots>> & Required<Omit<OpenChamberRouteDependencies, 'desktopUpdater' | 'readUpdateShells'>> & {
    updateShellSource: UpdateShellSource;
} & {
    desktopUpdater: OpenChamberRouteDependencies['desktopUpdater'];
} & SayTtsDependencies & {
    normalizeDirectoryPath: (value: string) => string;
    uiPassword: string | null;
    accountLogin?: AccountLogin | null;
    sessionRuntime: Required<SessionSnapshots>;
    agentToolRuntime: AgentTool;
    limitFailoverRuntime: Pick<ReturnType<typeof createLimitFailoverRuntime>, 'registerRoutes'> | null;
    registerExternalBridgeRoutes?: (app: Application) => void;
    pluginNotificationEmitter: Parameters<typeof registerNotificationEmitRoutes>[1]['emitter'];
};
export declare const configureHttpServer: (server: Server, dockerHealthTarget: string | undefined) => string | undefined;
export declare const createBootstrapRuntime: (dependencies: BootstrapDependencies) => {
    setupBaseRoutes: (app: Application, options: BaseRoutesOptions) => {
        uiAuthController: {
            enabled: boolean;
            accountLoginStatus: () => {
                available: boolean;
            };
            issueAccountSession: (_req: import("../shared/http-contracts.js").Request, _res: import("../shared/http-contracts.js").Response, _account: import("../ui-auth/account-session.js").SessionAccount) => Promise<boolean>;
            requireAuth: import("../shared/http-contracts.js").RequestHandler;
            requireSessionAuth: import("../shared/http-contracts.js").RequestHandler;
            resolveAuthContext: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>, res: {
                setHeader: (name: string, value: string) => void;
            } | null, { allowClientAuth, allowUrlToken }?: {
                allowClientAuth?: boolean | undefined;
                allowUrlToken?: boolean | undefined;
            }) => Promise<import("../ui-auth/ui-auth.js").AuthContext | null>;
            urlAuthClientOf: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>) => import("../ui-auth/url-auth-tokens.js").UrlAuthentication | null;
            handleSessionStatus: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handleSessionCreate: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handleUrlAuthToken: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<import("../shared/http-contracts.js").Response<unknown> | undefined>;
            handlePasskeyStatus: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRegistrationOptions: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRegistrationVerify: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyAuthenticationOptions: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyAuthenticationVerify: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyList: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRevoke: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handleResetAuth: (_req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            ensureSessionToken: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>, res: {
                setHeader: (name: string, value: string) => void;
            } | null) => Promise<string | null>;
            socketCredentialOf: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>) => Promise<{
                clientId: string | null;
            } | null>;
            dispose: () => void;
            handlePasskeyRename?: undefined;
        } | {
            enabled: boolean;
            accountLoginStatus: () => {
                available: boolean;
            };
            issueAccountSession: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response, account: import("../ui-auth/account-session.js").SessionAccount) => Promise<boolean>;
            requireAuth: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response, next: import("../shared/http-contracts.js").NextFunction) => Promise<void>;
            requireSessionAuth: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response, next: import("../shared/http-contracts.js").NextFunction) => Promise<void>;
            resolveAuthContext: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>, _res: {
                setHeader: (name: string, value: string) => void;
            } | null, { allowClientAuth, allowUrlToken }?: {
                allowClientAuth?: boolean | undefined;
                allowUrlToken?: boolean | undefined;
            }) => Promise<import("../ui-auth/ui-auth.js").AuthContext | null>;
            urlAuthClientOf: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>) => import("../ui-auth/url-auth-tokens.js").UrlAuthentication | null;
            handleSessionStatus: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handleSessionCreate: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handleUrlAuthToken: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<import("../shared/http-contracts.js").Response<unknown> | undefined>;
            handlePasskeyStatus: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRegistrationOptions: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handlePasskeyRegistrationVerify: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handlePasskeyAuthenticationOptions: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handlePasskeyAuthenticationVerify: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => Promise<void>;
            handlePasskeyList: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRevoke: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handlePasskeyRename: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            handleResetAuth: (req: import("../shared/http-contracts.js").Request, res: import("../shared/http-contracts.js").Response) => void;
            ensureSessionToken: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>, _res: {
                setHeader: (name: string, value: string) => void;
            } | null) => Promise<string | null>;
            socketCredentialOf: (req: Pick<import("http").IncomingMessage, "headers" | "method" | "url"> & Partial<Pick<import("../shared/http-contracts.js").Request<unknown, Record<string, string>, import("../shared/http-contracts.js").Query>, "baseUrl" | "originalUrl" | "path" | "query" | "secure">>) => Promise<{
                clientId: string | null;
            } | null>;
            dispose: () => void;
        };
    };
};
export {};
