import type { Response } from '../shared/http-contracts.js';

export interface UpstreamReadOptions {
  res?: Pick<Response, 'writableEnded' | 'destroyed' | 'once' | 'off'> | null;
  timeoutMs: number;
}

export const createUpstreamReadSignal = ({ res = null, timeoutMs }: UpstreamReadOptions) => {
  const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null;
  const client = new AbortController();
  const abort = () => {
    if (res?.writableEnded) return;
    client.abort();
  };
  if (res?.destroyed) {
    abort();
  } else {
    res?.once?.('close', abort);
  }
  const signal = timeout ? AbortSignal.any([timeout, client.signal]) : client.signal;
  signal.addEventListener('abort', () => res?.off?.('close', abort), { once: true });
  return signal;
};
