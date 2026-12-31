import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
import type { BearerRequest, RemoteClient } from '../client-auth/contracts.js';
import { type RequestAccount } from '../client-auth/client-connections.js';
type ScopeRequest = Pick<Request, 'headers' | 'socket' | 'connection'> & Partial<Pick<Request, 'hostname'>>;
export interface TunnelSession {
    sessionId: string;
    tunnelId: string;
    mode: string | null;
    publicUrl: string | null;
    createdAt: number;
    lastSeenAt: number;
    expiresAt: number;
    revokedAt: number | null;
    revokedReason: string | null;
    expiredAt: number | null;
    isAuthorized: (() => boolean) | null;
    account: RequestAccount | null;
}
export interface TunnelSessionSummary extends Omit<TunnelSession, 'revokedReason' | 'expiredAt' | 'isAuthorized' | 'account'> {
    status: 'active' | 'inactive';
    inactiveReason: string | null;
}
export type BootstrapExchangeResult = {
    ok: true;
    sessionExpiresAt: number;
} | {
    ok: false;
    reason: 'rate-limited';
    retryAfter: number;
} | {
    ok: false;
    reason: 'inactive' | 'missing-token' | 'expired' | 'tunnel-mismatch' | 'invalid-token';
};
export type HubBearerCheck = (token: string, req: BearerRequest) => Promise<string | null>;
export declare const hubBearerCheck: (authenticate: (token: string, req: BearerRequest) => Promise<{
    client?: RemoteClient;
} | null>) => HubBearerCheck;
export type SubscribeClientRevoked = (listener: (clientId: string) => void) => () => void;
export declare const createTunnelAuth: ({ authenticateHubBearer, subscribeClientRevoked }?: {
    authenticateHubBearer?: HubBearerCheck;
    subscribeClientRevoked?: SubscribeClientRevoked;
}) => {
    classifyRequestScope: (req: ScopeRequest) => "local" | "tunnel" | "unknown-public";
    setActiveTunnel: ({ tunnelId, publicUrl, mode }: {
        tunnelId: string;
        publicUrl: string;
        mode?: string | null;
    }) => void;
    clearActiveTunnel: () => void;
    revokeTunnelArtifacts: (tunnelId: string) => {
        revokedBootstrapCount: number;
        invalidatedSessionCount: number;
    };
    issueBootstrapToken: ({ ttlMs, account }: {
        ttlMs: number | null;
        account?: RequestAccount | null;
    }) => {
        token: string;
        expiresAt: number | null;
    };
    setAccountAuthorizer: (authorize: (account: RequestAccount) => boolean) => void;
    getBootstrapStatus: () => {
        hasBootstrapToken: boolean;
        bootstrapExpiresAt: number | null;
    };
    requireTunnelSession: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    getTunnelSessionFromRequest: (req: Pick<Request, 'headers'>) => TunnelSession | null;
    hasHubBearer: (req: BearerRequest) => Promise<boolean>;
    hubClientOf: (req: BearerRequest) => Promise<string | null>;
    bindHubClient: (clientId: string, invalidate: () => void) => () => void;
    bindTunnelSession: (req: Pick<Request, 'headers'>, invalidate: () => void) => (() => void) | null;
    exchangeBootstrapToken: ({ req, res, token, sessionTtlMs }: {
        req: Request;
        res: Response;
        token: unknown;
        sessionTtlMs: number;
    }) => BootstrapExchangeResult;
    issueAuthorizedSession: ({ req, res, sessionTtlMs, isAuthorized, account }: {
        req: Request;
        res: Response;
        sessionTtlMs: number;
        isAuthorized: () => boolean;
        account: RequestAccount;
    }) => boolean;
    listTunnelSessions: () => TunnelSessionSummary[];
    clearTunnelSessionCookie: (req: Request, res: Response) => void;
    getActiveTunnelId: () => string | null;
    getActiveTunnelHost: () => string | null;
    getActiveTunnelOrigin: () => string | null;
    getActiveTunnelMode: () => string | null;
};
export {};
