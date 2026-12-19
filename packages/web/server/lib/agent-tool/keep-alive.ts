import { RENDER_ACCEPTED_HEADER } from './render-tool.js';
import type { ResultFields } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';

const KEEP_ALIVE_MS = 60_000;

export const keepResponseAlive = (res: Response, intervalMs = KEEP_ALIVE_MS) => {
  const start = (headers: Record<string, string> = {}) => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-transform', ...headers });
    res.write(' ');
  };
  const timer = setInterval(() => start(), intervalMs);
  return {
    accept: () => start({ [RENDER_ACCEPTED_HEADER]: '1' }),
    send: (result: ResultFields) => (res.headersSent ? res.end(JSON.stringify(result)) : res.json(result)),
    stop: () => clearInterval(timer),
  };
};
