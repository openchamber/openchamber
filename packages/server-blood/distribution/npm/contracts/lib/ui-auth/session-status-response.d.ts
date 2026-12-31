import type { RequestHandler, Response } from '../shared/http-contracts.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { lockedAccountLogin } from './account-session.js';
import type { createUiAuth } from './ui-auth.js';
type SessionStatusBody = {
    authenticated: boolean;
    locked?: true;
    disabled?: true;
    clientAuthRequired?: true;
    scope?: 'client' | 'tunnel';
    tunnelLocked?: true;
    accountLogin?: ReturnType<typeof lockedAccountLogin>;
};
export declare const sendSessionStatus: (res: Response, status: 200 | 401, body: SessionStatusBody) => void;
export declare const createSessionStatusHandler: (tunnelAuth: Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getTunnelSessionFromRequest' | 'clearTunnelSessionCookie'>, uiAuth: Pick<ReturnType<typeof createUiAuth>, 'accountLoginStatus' | 'handleSessionStatus'>) => RequestHandler;
export {};
