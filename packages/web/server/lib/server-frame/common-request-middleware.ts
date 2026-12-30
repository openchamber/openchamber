import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { allowsLocalDevOrigins, resolveClientCorsHeaders } from '../security/request-security.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { isInboundWebhookRequest } from './api-auth-gate.js';

export interface CommonRequestDependencies {
  express: ExpressFactory;
  verboseRequestLogs?: boolean;
  skipBodyParsing?: (req: Request) => boolean;
  authenticateBearerToken?: ReturnType<typeof createRemoteClientAuthRuntime>['authenticateBearerToken'];
}

const allowsBrowserWrite = (req: Request, allowLocalDevOrigins: boolean) => {
  if (resolveClientCorsHeaders(req, { allowLocalDevOrigins })) return true;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const { origin } = req.headers;
  if (origin === undefined) return true;
  const forwarded = req.headers['x-forwarded-host'];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const host = firstForwarded?.split(',')[0]?.trim() || req.headers.host;
  if (!host) return false;
  const authority = host.toLowerCase();
  return origin === `https://${authority}` || origin === `http://${authority}`;
};

export const registerCommonRequestMiddleware = (app: Application, dependencies: CommonRequestDependencies) => {
  const { express, verboseRequestLogs = false, skipBodyParsing = () => false } = dependencies;
  const allowLocalDevOrigins = allowsLocalDevOrigins(process.env);

  app.use(async (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS'
      || isInboundWebhookRequest(req) || allowsBrowserWrite(req, allowLocalDevOrigins)) return next();
    const token = getBearerTokenFromRequest(req);
    if (token && (await dependencies.authenticateBearerToken?.(token, req))?.ok) return next();
    res.status(403).json({ error: 'Cross-origin request denied' });
  });

  app.use((req, res, next) => {
    if (skipBodyParsing(req) || isInboundWebhookRequest(req)) {
      next();
    } else if (req.path === '/api/config/themes' || req.path.startsWith('/api/config/themes/')) {
      express.json({ limit: '1mb' })(req, res, next);
    } else if (req.path.startsWith('/api/behavior')) {
      const contentLength = parseInt(req.headers['content-length'] || '0', 10);
      if (contentLength > 1024 * 1024) {
        return res.status(413).json({ error: 'Content exceeds maximum size of 1048576 bytes' });
      }
      express.json({ limit: '1mb' })(req, res, next);
    } else if (req.path.startsWith('/api/source-control')) {
      express.json({ limit: '256kb' })(req, res, next);
    } else if (
      req.path.startsWith('/api/config/agents') ||
      req.path.startsWith('/api/config/commands') ||
      req.path.startsWith('/api/config/mcp') ||
      req.path.startsWith('/api/config/snippets') ||
      req.path.startsWith('/api/config/settings') ||
      req.path.startsWith('/api/config/skill') ||
      req.path.startsWith('/api/config/plugins') ||
      req.path.startsWith('/api/config/websearch') ||
      req.path.startsWith('/api/config/warming') ||
      req.path === '/api/config/compaction' ||
      req.path === '/api/config/video-model' ||
      req.path === '/api/config/model-visibility' ||
      /^\/api\/config\/provider-account-switch\/[^/]+$/.test(req.path) ||
      /^\/api\/config\/provider-icon\/[^/]+$/.test(req.path) ||
      req.path.startsWith('/api/session-warming') ||
      req.path.startsWith('/api/projects') ||
      req.path.startsWith('/api/fs') ||
      req.path.startsWith('/api/git') ||
      req.path.startsWith('/api/magic-prompts') ||
      req.path.startsWith('/api/hooks') ||
      req.path.startsWith('/api/prompts') ||
      req.path.startsWith('/api/terminal') ||
      req.path.startsWith('/api/opencode') ||
      req.path === '/api/openchamber/directory' ||
      req.path.startsWith('/api/push') ||
      req.path.startsWith('/api/notifications') ||
      req.path.startsWith('/api/message-queue') ||
      req.path.startsWith('/api/auto-review') ||
      req.path.startsWith('/api/provider') ||
      req.path.startsWith('/api/session-folders') ||
      req.path.startsWith('/api/small-model') ||
      req.path.startsWith('/api/walkthrough') ||
      req.path.startsWith('/api/goals') ||
      req.path.startsWith('/api/text') ||
      req.path.startsWith('/api/voice') ||
      req.path.startsWith('/api/environment') ||
      req.path.startsWith('/api/tts') ||
      req.path.startsWith('/api/openchamber/tunnel') ||
      req.path.startsWith('/api/openchamber/spaces')
    ) {
      express.json({ limit: '50mb' })(req, res, next);
    } else if (req.path.startsWith('/api')) {
      next();
    } else {
      express.json({ limit: '50mb' })(req, res, next);
    }
  });

  const urlencoded = express.urlencoded({ extended: true, limit: '50mb' });
  app.use((req, res, next) => {
    if (skipBodyParsing(req) || isInboundWebhookRequest(req)) {
      next();
      return;
    }
    urlencoded(req, res, next);
  });

  app.use((req, _res, next) => {
    if (verboseRequestLogs) {
      console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    }
    next();
  });
};
