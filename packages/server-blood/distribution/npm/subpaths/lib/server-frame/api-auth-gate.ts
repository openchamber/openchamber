import { binding } from '../../native.js';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import { NOTIFICATION_EMIT_PATH } from '../notifications/emit-route.js';
import { FREE_PORT_PATH } from './free-port-route.js';
import type { NextFunction, Request } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/server-frame/api-auth-gate.js';

type Method = Request['method'];
const isWebhook = binding<(method: Method, path: string) => boolean>('npmFrame.webhook');
const isGated = binding<(method: Method, path: string, emit: string, freePort: string) => boolean>('npmFrame.gated');
const isOpenRead = binding<(method: Method, path: string) => boolean>('npmFrame.openRead');
const isClientStream = binding<(method: Method, path: string) => boolean>('npmFrame.clientStream');
const requested = (req: Request) => (req.originalUrl || '').split('?', 1).join('');

export const isInboundWebhookRequest: typeof API.isInboundWebhookRequest = req => isWebhook(req.method, requested(req));
export const isRouteGatedApiRequest: typeof API.isRouteGatedApiRequest = req => isGated(req.method, requested(req), NOTIFICATION_EMIT_PATH, FREE_PORT_PATH);
export const createApiAuthGate: typeof API.createApiAuthGate = ({ tunnelAuthController: tunnel, uiAuthController: ui }) => async (req, res, next) => {
  const path = req.baseUrl ? `/api${req.path}` : req.path;
  if (requested(req) === '/api/git/repository-credential' || isOpenRead(req.method, path)) return next();
  const scope = tunnel.classifyRequestScope(req);
  const admit: NextFunction = !isClientStream(req.method, path) ? next : cause => {
    if (cause === undefined) res.once('close', trackRequestClientConnection(req, () => res.destroy()));
    next(cause);
  };
  return scope === 'tunnel' || scope === 'unknown-public' ? tunnel.requireTunnelSession(req, res, admit) : ui.requireAuth(req, res, admit);
};
