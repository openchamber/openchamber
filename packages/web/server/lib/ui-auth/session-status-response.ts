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

export const sendSessionStatus = (res: Response, status: 200 | 401, body: SessionStatusBody) => {
  const text = JSON.stringify(body);
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
};

export const createSessionStatusHandler = (
  tunnelAuth: Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getTunnelSessionFromRequest' | 'clearTunnelSessionCookie'>,
  uiAuth: Pick<ReturnType<typeof createUiAuth>, 'accountLoginStatus' | 'handleSessionStatus'>,
): RequestHandler => async (req, res) => {
  const requestScope = tunnelAuth.classifyRequestScope(req);
  if (requestScope === 'tunnel' || requestScope === 'unknown-public') {
    const tunnelSession = tunnelAuth.getTunnelSessionFromRequest(req);
    if (tunnelSession) return sendSessionStatus(res, 200, { authenticated: true, scope: 'tunnel' });
    tunnelAuth.clearTunnelSessionCookie(req, res);
    return sendSessionStatus(res, 401, { authenticated: false, locked: true, tunnelLocked: true, accountLogin: uiAuth.accountLoginStatus() });
  }

  try {
    await uiAuth.handleSessionStatus(req, res);
  } catch {
    res.status(500).json({ error: 'Internal server error' });
  }
};
