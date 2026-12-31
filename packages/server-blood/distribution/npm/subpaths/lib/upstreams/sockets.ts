import { STATUS_CODES } from 'node:http';
import { binding } from '../../native.js';
import { DEV_TUNNEL_PATH } from '../../dev-tunnel-path.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import type * as API from '../../../contracts/lib/upstreams/sockets.js';
import type { UpstreamFailure } from './contracts.js';

export { DEV_TUNNEL_PATH };
const denial = binding<(code: 'unauthorized' | 'client_auth_required' | 'invalid_origin') => UpstreamFailure>('npmFrame.upgrade');
export const refuseUpgrade: typeof API.refuseUpgrade = (socket, status, code, message) => {
  if (socket.destroyed) return;
  const body = Buffer.from(JSON.stringify({ error: message, code }));
  const reason = /^(400|401|403|404|500|502|503)$/.test(String(status)) ? STATUS_CODES[String(status)] : 'Bad Request';
  try {
    socket.write([`HTTP/1.1 ${status} ${reason}`, 'Connection: close', 'Content-Type: application/json; charset=utf-8', `Content-Length: ${body.length}`, '', ''].join('\r\n'));
    socket.end(body);
  } catch { socket.destroy(); }
};

export const createUpgradeAuthorizer: typeof API.createUpgradeAuthorizer = ({ uiAuthController: auth, isRequestOriginAllowed: allowed }) => async (req, path) => {
  if (isOpaqueOriginRequest(req)) return denial('invalid_origin');
  if (!needsSocketAuth(auth?.enabled, req)) return await isPasswordlessSocketOriginAllowed(req, allowed) ? null : denial('invalid_origin');
  if (!auth) return denial('unauthorized');
  if (path === DEV_TUNNEL_PATH) {
    const context = await auth.resolveAuthContext(req, null, { allowUrlToken: true });
    if (!context) return denial('unauthorized');
    if (!String(req.headers.origin ?? '').trim()) return context.type === 'client' ? null : denial('client_auth_required');
  } else if (!await auth.ensureSessionToken(req, null)) return denial('unauthorized');
  return await allowed(req) ? null : denial('invalid_origin');
};

export function createSocketTracker<Entry>() {
  const sockets = new Map<string, Set<Entry>>();
  return {
    count: (id: string) => sockets.get(id)?.size ?? 0,
    track(id: string, entry: Entry) {
      const entries = sockets.get(id) ?? new Set<Entry>();
      entries.add(entry);
      sockets.set(id, entries);
    },
    untrack(id: string, entry: Entry) {
      const entries = sockets.get(id);
      if (entries?.delete(entry) && !entries.size) sockets.delete(id);
    },
    all: () => Array.from(sockets.values()).flatMap(group => [...group]),
    clear: () => sockets.clear(),
  };
}
