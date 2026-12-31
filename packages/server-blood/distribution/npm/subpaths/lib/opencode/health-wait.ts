import { setTimeout as delay } from 'node:timers/promises';
import { binding } from '../../native.js';

export const HEALTH_WAIT_MAX_MS = 8000;
export const parseHealthWaitMs = binding<(input: unknown) => number>('core.waitMs');

interface Probe<T> {
  probe(): Promise<T>;
  intervalMs?: number;
  now?(): number;
}

export function createSharedHealthProbe<T>({ probe, intervalMs = 100, now = Date.now }: Probe<T>) {
  let previous: Promise<T> | undefined;
  let since = 0;
  return () => {
    const time = now();
    if (previous && time - since < intervalMs) return previous;
    const request = probe();
    since = time;
    previous = request;
    request.catch(() => {
      if (previous === request) previous = undefined;
    });
    return request;
  };
}

export async function waitForOpenCodeHealth<T extends { healthy: boolean; final?: boolean }>({
  probe, intervalMs = 100, now = Date.now, waitMs, sleep = delay, isAborted = () => false,
}: Probe<T> & { waitMs: number; sleep?(ms: number): Promise<void>; isAborted?(): boolean }) {
  const end = now() + waitMs;
  let current = await probe();
  while (!current.healthy && !current.final && !isAborted()) {
    const left = end - now();
    if (left <= 0) break;
    await sleep(Math.min(intervalMs, left));
    if (isAborted()) break;
    current = await probe();
  }
  return current;
}
