import { binding } from '../../native.js';
import { allowsLocalDevOrigins, resolveClientCorsHeaders } from '../security/request-security.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { isInboundWebhookRequest } from './api-auth-gate.js';
import type { Request } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/server-frame/common-request-middleware.js';
export type { CommonRequestDependencies } from '../../../contracts/lib/server-frame/common-request-middleware.js';

const allowsWrite = binding<(headers: Request['headers']) => boolean>('npmFrame.browserWrite');
const bodyLimit = binding<(path: string, length: number) => string | false | null>('npmFrame.bodyLimit');

export const registerCommonRequestMiddleware: typeof API.registerCommonRequestMiddleware = (app, {
  express, verboseRequestLogs = false, skipBodyParsing = () => false, authenticateBearerToken,
}) => {
  const allowLocalDevOrigins = allowsLocalDevOrigins(process.env);
  const keepsBody = (req: Request) => skipBodyParsing(req) || isInboundWebhookRequest(req);
  app.use(async (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? '') || isInboundWebhookRequest(req)
      || resolveClientCorsHeaders(req, { allowLocalDevOrigins }) || allowsWrite(req.headers)) return next();
    const token = getBearerTokenFromRequest(req);
    if (token && (await authenticateBearerToken?.(token, req))?.ok) return next();
    res.status(403).json({ error: 'Cross-origin request denied' });
  });
  app.use((req, res, next) => {
    const limit = keepsBody(req) ? null : bodyLimit(req.path, Number.parseInt(req.headers['content-length'] || '0', 10));
    if (limit === null) return next();
    if (limit === false) return res.status(413).json({ error: 'Content exceeds maximum size of 1048576 bytes' });
    express.json({ limit })(req, res, next);
  });
  const form = express.urlencoded({ extended: true, limit: '50mb' });
  app.use((req, res, next) => { if (keepsBody(req)) next(); else form(req, res, next); });
  app.use((req, _res, next) => {
    if (verboseRequestLogs) console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
  });
};
