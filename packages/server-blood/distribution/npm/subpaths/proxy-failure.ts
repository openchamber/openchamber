import type { ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { binding } from './native.js';
import { diagnosticApiRoute, diagnosticErrorMessage } from './lib/diagnostics/vocabulary.js';
import type { Request, Response } from './lib/shared/http-contracts.js';

type Asked = Pick<Request, 'method' | 'originalUrl' | 'url'>;
const format = binding<<E>(method: string | undefined, route: string, handler: string, error: E, timedOut: boolean,
  read: typeof diagnosticErrorMessage) => string>('core.gatewayFailure');
export const isTimeout = binding<<E>(error: E) => boolean>('core.gatewayTimeout');
export const failureClass = binding<<E>(error: E) => string | undefined>('core.gatewayClass');

function route(req: Asked) {
  try {
    const mapped = diagnosticApiRoute(new URL(req.originalUrl || req.url, 'http://localhost').pathname);
    return mapped === '/other' ? '/api/other' : mapped;
  } catch { return '/api/other'; }
}
export function logFailure<E>(req: Asked, handler: string, error: E, timedOut = false) {
  console.error(`[proxy] OpenCode proxy error: ${format(req?.method, route(req), handler, error, timedOut, diagnosticErrorMessage)}`);
}
export const isAbort = <E>(error: E) => error instanceof Object && 'name' in error && error.name === 'AbortError';
export const reason = <E>(error: E) => (error instanceof Object && 'message' in error ? error.message : undefined) ?? error;
export const failureText = (status: number) => status === 504 ? 'OpenCode upstream timed out' : 'OpenCode service unavailable';

const isResponse = (res: Response | ServerResponse | Socket): res is Response => 'status' in res && res.status instanceof Function;
export function sendFailure(res: Response | ServerResponse | Socket, status: number) {
  if (!res || ('headersSent' in res && res.headersSent) || res.writableEnded || !isResponse(res)) return false;
  res.status(status).json({ error: failureText(status) });
  return true;
}
