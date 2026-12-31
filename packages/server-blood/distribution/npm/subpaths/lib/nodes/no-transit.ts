import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { requestedDirectories } from '../../notification-sources.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { isHubRequest, markHubRequest } from '../upstreams/own-origin.js';
import { isSpaceKey, isUnderNodesRoot, SESSION_ID_ROUTE } from './paths.js';
import type { HubCandidate } from '../../../contracts/lib/upstreams/own-origin.js';
import type * as API from '../../../contracts/lib/nodes/no-transit.js';

export const NO_TRANSIT = {
  status: 400, code: 'no_transit', message: "A hub may reach this machine's own sessions only, not another machine or a space through it.",
};
const refusal = { error: NO_TRANSIT.message, code: NO_TRANSIT.code };
const ownState = new Set(['/api/session', '/api/event', '/api/global/event', '/api/openchamber/events', '/api/sessions/status']);
const pendingPath = '/api/openchamber/nodes/socket-pending';

export const namesAnotherUpstream: typeof API.namesAnotherUpstream = (req, url) => url.pathname.toLowerCase().startsWith('/api/spaces/') ||
  requestedDirectories(req, url).some(directory => isUnderNodesRoot(directory) || isSpaceKey(directory));
export const skipRemotesForHub: typeof API.skipRemotesForHub = remotes => (req, res, next) =>
  isHubRequest(req) ? next() : remotes(req, res, next);
function clientToken(req: Pick<IncomingMessage, 'headers'>) {
  const token = getBearerTokenFromRequest(req);
  return token && /^oc_client_\S+$/i.test(token) ? token : null;
}
const digest = (token: string) => createHash('sha256').update(token).digest('base64url');
function refuse(socket: Duplex) {
  socket.write(`HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(refusal)}`);
  socket.destroy();
}

export const createNoTransitGuard: typeof API.createNoTransitGuard = ({ hubOfToken, hubOfUrlToken = () => null, marksHub = () => false }) => {
  const known = new Set<string>();
  async function identify(req: HubCandidate) {
    if (isHubRequest(req)) return true;
    const token = clientToken(req);
    const hub = token && await hubOfToken(token, req).catch(() => null);
    if (!token || !hub) return false;
    const key = digest(token);
    known.delete(key);
    known.add(key);
    const [oldest] = known;
    if (known.size > 256 && oldest !== undefined) known.delete(oldest);
    markHubRequest(req, hub.hubServerId);
    return true;
  }
  return {
    identify,
    async middleware(req, res, next) {
      const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
      const outside = namesAnotherUpstream(req, url);
      if (outside && hubOfUrlToken(req)) return res.status(NO_TRANSIT.status).json(refusal);
      const { pathname } = url;
      const relevant = outside || ownState.has(pathname) || SESSION_ID_ROUTE.test(pathname) || marksHub(req.method ?? 'GET', pathname);
      if (clientToken(req) === null || !relevant) return next();
      if (await identify(req) && outside) return res.status(NO_TRANSIT.status).json(refusal);
      next();
    },
    guardUpgrade: inner => (req, socket, head) => {
      if (!namesAnotherUpstream(req, new URL(req.url ?? '/', 'http://localhost'))) return inner(req, socket, head);
      if (hubOfUrlToken(req)) return refuse(socket);
      const token = clientToken(req);
      if (token === null) return inner(req, socket, head);
      if (known.has(digest(token))) return refuse(socket);
      const { url } = req;
      req.url = pendingPath;
      socket.on('error', () => undefined);
      void identify(req).then(hub => {
        if (hub) return refuse(socket);
        req.url = url;
        inner(req, socket, head);
      });
    },
  };
};
