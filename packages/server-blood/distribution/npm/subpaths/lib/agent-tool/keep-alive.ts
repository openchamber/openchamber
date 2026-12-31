import type { Response } from '../shared/http-contracts.js';

export function keepResponseAlive(res: Response, intervalMs = 60_000) {
  function write(accepted = false) {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-transform',
        ...(accepted ? { 'x-openchamber-render-accepted': '1' } : {}),
      });
    }
    res.write(' ');
  }
  const timer = setInterval(write, intervalMs);
  return {
    stop: () => clearInterval(timer),
    accept: () => write(true),
    send: (result: unknown) => res.headersSent ? res.end(JSON.stringify(result)) : res.json(result),
  };
}
