import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { RequestOriginChecker } from '../security/request-security.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { UpstreamFailure } from './contracts.js';

export const DEV_TUNNEL_PATH = '/api/dev-tunnel';

const STATUS_TEXT = Object.fromEntries([
  [400, 'Bad Request'], [401, 'Unauthorized'], [403, 'Forbidden'], [404, 'Not Found'],
  [500, 'Internal Server Error'], [502, 'Bad Gateway'], [503, 'Service Unavailable'],
]);

export const refuseUpgrade = <Status, Code, Message>(socket: Duplex, status: Status, code: Code, message: Message) => {
  if (socket.destroyed) return;
  const body = Buffer.from(JSON.stringify({ error: message, code }), 'utf8');
  try {
    socket.write(`HTTP/1.1 ${status} ${STATUS_TEXT[String(status)] ?? 'Bad Request'}\r\nConnection: close\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n`);
    socket.end(body);
  } catch {
    socket.destroy();
  }
};

export function createUpgradeAuthorizer({ uiAuthController, isRequestOriginAllowed }: {
  uiAuthController: ReturnType<typeof createUiAuth> | null;
  isRequestOriginAllowed: RequestOriginChecker;
}) {
  return async (req: IncomingMessage, innerPath: string): Promise<UpstreamFailure | null> => {
    if (isOpaqueOriginRequest(req)) return { status: 403, code: 'invalid_origin', message: 'Invalid origin' };
    if (!needsSocketAuth(uiAuthController?.enabled, req)) {
      return await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed)
        ? null
        : { status: 403, code: 'invalid_origin', message: 'Invalid origin' };
    }
    if (!uiAuthController) return { status: 401, code: 'unauthorized', message: 'UI authentication required' };
    if (innerPath === DEV_TUNNEL_PATH) {
      const auth = await uiAuthController.resolveAuthContext(req, null, { allowUrlToken: true });
      if (!auth) return { status: 401, code: 'unauthorized', message: 'UI authentication required' };
      const hasOrigin = String(req.headers.origin ?? '').trim() !== '';
      if (hasOrigin && !await isRequestOriginAllowed(req)) return { status: 403, code: 'invalid_origin', message: 'Invalid origin' };
      if (!hasOrigin && auth.type !== 'client') return { status: 403, code: 'client_auth_required', message: 'Client authentication required' };
      return null;
    }
    if (!await uiAuthController.ensureSessionToken(req, null)) return { status: 401, code: 'unauthorized', message: 'UI authentication required' };
    if (!await isRequestOriginAllowed(req)) return { status: 403, code: 'invalid_origin', message: 'Invalid origin' };
    return null;
  };
}

export function createSocketTracker<Entry>() {
  const open = new Map<string, Set<Entry>>();
  const count = (id: string) => open.get(id)?.size ?? 0;
  return {
    count,
    track(id: string, entry: Entry) {
      let entries = open.get(id);
      if (!entries) {
        entries = new Set();
        open.set(id, entries);
      }
      entries.add(entry);
    },
    untrack(id: string, entry: Entry) {
      open.get(id)?.delete(entry);
      if (count(id) === 0) open.delete(id);
    },
    all: () => [...open.values()].flatMap((entries) => [...entries]),
    clear: () => open.clear(),
  };
}
