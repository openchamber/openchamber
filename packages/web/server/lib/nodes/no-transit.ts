import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { isString } from '../event-stream/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { isHubRequest, markHubRequest } from '../upstreams/own-origin.js';
import type { HubCandidate } from '../upstreams/own-origin.js';
import { isSpaceKey, isUnderNodesRoot, SESSION_ID_ROUTE } from './paths.js';

const CLIENT_BEARER = /^Bearer\s+(oc_client_\S+)$/i;
const OWN_STATE_ROUTES = new Set(['/api/session', '/api/event', '/api/global/event', '/api/openchamber/events', '/api/sessions/status']);
const SPACE_PREFIX = '/api/spaces/';
const HUB_MEMORY = 256;
const PENDING_UPGRADE_PATH = '/api/openchamber/nodes/socket-pending';

export const NO_TRANSIT = { status: 400, code: 'no_transit', message: 'A hub may reach this machine\'s own sessions only, not another machine or a space through it.' };

type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;

const bearerOf = (req: Pick<IncomingMessage, 'headers'>) => {
  const header = req.headers.authorization;
  return isString(header) ? CLIENT_BEARER.exec(header.trim())?.[1] ?? null : null;
};

const fingerprint = (token: string) => crypto.createHash('sha256').update(token).digest('base64url');

export const namesAnotherUpstream = (req: DirectoryRequest, url: URL) => url.pathname.toLowerCase().startsWith(SPACE_PREFIX)
  || requestedDirectories(req, url).some((directory) => isUnderNodesRoot(directory) || isSpaceKey(directory));

export const skipRemotesForHub = (remotes: RequestHandler): RequestHandler => (req, res, next) => {
  if (isHubRequest(req)) next();
  else remotes(req, res, next);
};

export function createNoTransitGuard({ hubOfToken, hubOfUrlToken = () => null, marksHub = () => false }: {
  hubOfToken: (token: string, req: HubCandidate) => Promise<{ hubServerId: string | null } | null>;
  hubOfUrlToken?: (req: IncomingMessage) => { hubServerId: string | null } | null;
  marksHub?: (method: string, pathname: string) => boolean;
}) {
  const knownHubs = new Map<string, true>();

  const remember = (token: string) => {
    const key = fingerprint(token);
    knownHubs.delete(key);
    knownHubs.set(key, true);
    if (knownHubs.size > HUB_MEMORY) knownHubs.delete(knownHubs.keys().next().value ?? '');
  };

  const identify = async (req: HubCandidate) => {
    if (isHubRequest(req)) return true;
    const token = bearerOf(req);
    if (token === null) return false;
    const hub = await hubOfToken(token, req).catch(() => null);
    if (!hub) return false;
    remember(token);
    markHubRequest(req, hub.hubServerId);
    return true;
  };

  const middleware: RequestHandler = (req, res, next) => {
    const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
    const refused = namesAnotherUpstream(req, url);
    if (refused && hubOfUrlToken(req)) {
      res.status(NO_TRANSIT.status).json({ error: NO_TRANSIT.message, code: NO_TRANSIT.code });
      return;
    }
    if (bearerOf(req) === null) {
      next();
      return;
    }
    if (!refused && !OWN_STATE_ROUTES.has(url.pathname) && !SESSION_ID_ROUTE.test(url.pathname) && !marksHub(req.method ?? 'GET', url.pathname)) {
      next();
      return;
    }
    void identify(req).then((isHub) => {
      if (isHub && refused) {
        res.status(NO_TRANSIT.status).json({ error: NO_TRANSIT.message, code: NO_TRANSIT.code });
        return;
      }
      next();
    });
  };

  const refuseSocket = (socket: Duplex) => {
    socket.write(`HTTP/1.1 ${NO_TRANSIT.status} Bad Request\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ error: NO_TRANSIT.message, code: NO_TRANSIT.code })}`);
    socket.destroy();
  };

  const guardUpgrade = (inner: UpgradeListener): UpgradeListener => (req, socket, head) => {
    if (!namesAnotherUpstream(req, new URL(req.url ?? '/', 'http://localhost'))) {
      inner(req, socket, head);
      return;
    }
    if (hubOfUrlToken(req)) {
      refuseSocket(socket);
      return;
    }
    const token = bearerOf(req);
    if (token === null) {
      inner(req, socket, head);
      return;
    }
    if (knownHubs.has(fingerprint(token))) {
      refuseSocket(socket);
      return;
    }
    const requested = req.url;
    req.url = PENDING_UPGRADE_PATH;
    socket.on('error', () => undefined);
    void identify(req).then((isHub) => {
      if (isHub) {
        refuseSocket(socket);
        return;
      }
      req.url = requested;
      inner(req, socket, head);
    });
  };

  return { middleware, guardUpgrade, identify };
}
