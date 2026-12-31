import type * as API from '../../../contracts/lib/ui-auth/session-status-response.js';

export const sendSessionStatus: typeof API.sendSessionStatus = (res, status, body) => {
  const text = JSON.stringify(body);
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
};
export const createSessionStatusHandler: typeof API.createSessionStatusHandler = (tunnelAuth, uiAuth) => async (req, res) => {
  if (['tunnel', 'unknown-public'].includes(tunnelAuth.classifyRequestScope(req))) {
    if (tunnelAuth.getTunnelSessionFromRequest(req)) return sendSessionStatus(res, 200, { authenticated: true, scope: 'tunnel' });
    tunnelAuth.clearTunnelSessionCookie(req, res);
    return sendSessionStatus(res, 401, { authenticated: false, locked: true, tunnelLocked: true, accountLogin: uiAuth.accountLoginStatus() });
  }
  try { await uiAuth.handleSessionStatus(req, res); } catch { res.status(500).json({ error: 'Internal server error' }); }
};
