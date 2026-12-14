import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { resolveBasePath, stripBasePathFromRequestUrl } from '../shared/base-path.js';
import type { BasePathEnvironment } from '../shared/base-path.js';
import type { Application } from '../shared/http-contracts.js';

type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

export const withBasePathRequestRewrite = (app: Application, env: BasePathEnvironment): Application => {
  const basePath = resolveBasePath(env);
  if (!basePath) return app;
  app.use((req, _res, next) => {
    req.url = stripBasePathFromRequestUrl(req.url || '/', basePath);
    req.originalUrl = stripBasePathFromRequestUrl(req.originalUrl || req.url, basePath);
    next();
  });
  return app;
};

export const withBasePathUpgradeRewrite = (handler: UpgradeHandler, env: BasePathEnvironment): UpgradeHandler => {
  const basePath = resolveBasePath(env);
  if (!basePath) return handler;
  return (req, socket, head) => {
    req.url = stripBasePathFromRequestUrl(req.url || '/', basePath);
    handler(req, socket, head);
  };
};
