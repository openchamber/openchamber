import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { isInboundWebhookRequest } from './api-auth-gate.js';

export interface CommonRequestDependencies {
  express: ExpressFactory;
  verboseRequestLogs?: boolean;
  skipBodyParsing?: (req: Request) => boolean;
}

export const registerCommonRequestMiddleware = (app: Application, dependencies: CommonRequestDependencies) => {
  const { express, verboseRequestLogs = false, skipBodyParsing = () => false } = dependencies;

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
      req.path === '/api/config/model-visibility' ||
      /^\/api\/config\/provider-account-switch\/[^/]+$/.test(req.path) ||
      /^\/api\/config\/provider-icon\/[^/]+$/.test(req.path) ||
      req.path.startsWith('/api/session-warming') ||
      req.path.startsWith('/api/projects') ||
      req.path.startsWith('/api/fs') ||
      req.path.startsWith('/api/git') ||
      req.path.startsWith('/api/magic-prompts') ||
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
