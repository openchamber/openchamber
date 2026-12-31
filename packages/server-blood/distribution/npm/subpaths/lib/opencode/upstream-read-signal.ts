import type { ServerResponse } from 'node:http';

interface ReadOptions {
  res?: Pick<ServerResponse, 'destroyed' | 'writableEnded' | 'once' | 'off'> | null;
  timeoutMs: number;
}

export function createUpstreamReadSignal({ res, timeoutMs }: ReadOptions) {
  const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const controller = new AbortController();
  function onClose() {
    if (!res?.writableEnded) controller.abort();
  }
  if (res?.destroyed) onClose();
  else res?.once?.('close', onClose);
  const signal = timeout ? AbortSignal.any([timeout, controller.signal]) : controller.signal;
  signal.addEventListener('abort', () => res?.off?.('close', onClose), { once: true });
  return signal;
}
