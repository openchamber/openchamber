export { getBearerTokenFromRequest } from './bearer-token.js';
import type { IncomingMessage } from 'node:http';
import type { Request, Response, NextFunction, RequestHandler } from '../shared/http-contracts.js';
import type { BearerRequest, ClientInput, CreatedClient, RemoteClient } from '../client-auth/contracts.js';
import type { PasskeyOptions } from './ui-passkeys.js';
import type { AccountLogin } from '../openchamber-account/server.js';
import { type SessionAccount } from './account-session.js';
type AuthRequest = Pick<IncomingMessage, 'headers' | 'method' | 'url'> & Partial<Pick<Request, 'query' | 'originalUrl' | 'baseUrl' | 'path' | 'secure'>>;
type CookieResponse = {
    setHeader: (name: string, value: string) => void;
} | null;
export interface ClientAuthentication {
    ok: boolean;
    sessionToken?: string;
    clientId?: string;
    id?: string;
    client?: RemoteClient;
    hubServerId?: string | null;
}
export interface UiAuthOptions {
    password?: unknown;
    cookieName?: string;
    sessionTtlMs?: number;
    trustedSessionTtlMs?: number;
    readSettingsFromDiskMigrated?: PasskeyOptions['readSettingsFromDiskMigrated'];
    clientAuthController?: {
        authenticateBearerToken?: (token: string, req: BearerRequest) => Promise<ClientAuthentication | null>;
        createClient?: (input: ClientInput) => Promise<CreatedClient>;
        isClientUsable?: (clientId: string) => Promise<boolean>;
        subscribeRevoked?: (listener: (clientId: string) => void) => () => void;
    } | null;
    requireClientAuth?: boolean;
    accountLogin?: Pick<AccountLogin, 'target' | 'isCurrent' | 'browserLive'> | null;
    getServerId?: GetServerId;
}
export interface AuthContext {
    type: 'session' | 'client';
    token: string | null | undefined;
    clientId?: string | null;
    client?: RemoteClient | null;
}
import type { GetServerId } from '../server-frame/server-identity.js';
export declare const readSessionTtlMs: (raw: string | undefined, unitMs: number, fallbackMs: number) => number;
export declare const createUiAuth: ({ password, cookieName, sessionTtlMs, trustedSessionTtlMs, readSettingsFromDiskMigrated, clientAuthController, requireClientAuth, accountLogin, getServerId, }?: UiAuthOptions) => {
    enabled: boolean;
    accountLoginStatus: () => {
        available: boolean;
    };
    issueAccountSession: (_req: Request, _res: Response, _account: SessionAccount) => Promise<boolean>;
    requireAuth: RequestHandler;
    requireSessionAuth: RequestHandler;
    resolveAuthContext: (req: AuthRequest, res: CookieResponse, { allowClientAuth, allowUrlToken }?: {
        allowClientAuth?: boolean | undefined;
        allowUrlToken?: boolean | undefined;
    }) => Promise<AuthContext | null>;
    urlAuthClientOf: (req: AuthRequest) => import("./url-auth-tokens.js").UrlAuthentication | null;
    handleSessionStatus: (req: Request, res: Response) => Promise<void>;
    handleSessionCreate: (_req: Request, res: Response) => void;
    handleUrlAuthToken: (req: Request, res: Response) => Promise<Response<unknown> | undefined>;
    handlePasskeyStatus: (_req: Request, res: Response) => void;
    handlePasskeyRegistrationOptions: (_req: Request, res: Response) => void;
    handlePasskeyRegistrationVerify: (_req: Request, res: Response) => void;
    handlePasskeyAuthenticationOptions: (_req: Request, res: Response) => void;
    handlePasskeyAuthenticationVerify: (_req: Request, res: Response) => void;
    handlePasskeyList: (_req: Request, res: Response) => void;
    handlePasskeyRevoke: (_req: Request, res: Response) => void;
    handleResetAuth: (_req: Request, res: Response) => void;
    ensureSessionToken: (req: AuthRequest, res: CookieResponse) => Promise<string | null>;
    socketCredentialOf: (req: AuthRequest) => Promise<{
        clientId: string | null;
    } | null>;
    dispose: () => void;
    handlePasskeyRename?: undefined;
} | {
    enabled: boolean;
    accountLoginStatus: () => {
        available: boolean;
    };
    issueAccountSession: (req: Request, res: Response, account: SessionAccount) => Promise<boolean>;
    requireAuth: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    requireSessionAuth: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    resolveAuthContext: (req: AuthRequest, _res: CookieResponse, { allowClientAuth, allowUrlToken }?: {
        allowClientAuth?: boolean | undefined;
        allowUrlToken?: boolean | undefined;
    }) => Promise<AuthContext | null>;
    urlAuthClientOf: (req: AuthRequest) => import("./url-auth-tokens.js").UrlAuthentication | null;
    handleSessionStatus: (req: Request, res: Response) => Promise<void>;
    handleSessionCreate: (req: Request, res: Response) => Promise<void>;
    handleUrlAuthToken: (req: Request, res: Response) => Promise<Response<unknown> | undefined>;
    handlePasskeyStatus: (req: Request, res: Response) => void;
    handlePasskeyRegistrationOptions: (req: Request, res: Response) => Promise<void>;
    handlePasskeyRegistrationVerify: (req: Request, res: Response) => Promise<void>;
    handlePasskeyAuthenticationOptions: (req: Request, res: Response) => Promise<void>;
    handlePasskeyAuthenticationVerify: (req: Request, res: Response) => Promise<void>;
    handlePasskeyList: (req: Request, res: Response) => void;
    handlePasskeyRevoke: (req: Request, res: Response) => void;
    handlePasskeyRename: (req: Request, res: Response) => void;
    handleResetAuth: (req: Request, res: Response) => void;
    ensureSessionToken: (req: AuthRequest, _res: CookieResponse) => Promise<string | null>;
    socketCredentialOf: (req: AuthRequest) => Promise<{
        clientId: string | null;
    } | null>;
    dispose: () => void;
};
