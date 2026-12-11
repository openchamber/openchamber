import { z } from 'zod';

const RETRY_BASE_DELAY_MS = 2_000;
const RETRY_MAX_DELAY_MS = 60_000;
const SCHEDULED_MAX_ATTEMPTS = 10;

const getQueuedSendRetryDelayMs = (failures: number) =>
  Math.min(RETRY_BASE_DELAY_MS * 2 ** Math.max(failures - 1, 0), RETRY_MAX_DELAY_MS);

const hasMessage = (value: unknown): value is { message?: unknown } => value !== null && value !== undefined;

export const failureMessage = z.unknown().transform((error) => String((hasMessage(error) ? error.message : undefined) ?? error)).parse;

export const createSendFailures = ({ now, retryDelayMs = getQueuedSendRetryDelayMs, scheduledMaxAttempts = SCHEDULED_MAX_ATTEMPTS }: {
  now: () => number;
  retryDelayMs?: ((failures: number) => number) | undefined;
  scheduledMaxAttempts?: number | undefined;
}) => {
  const failures = new Map<string, { itemId: string; failures: number; nextAttemptAt: number }>();

  const backoffMs = (sessionId: string, headId: string) => {
    const failure = failures.get(sessionId);
    if (failure && failure.itemId !== headId) failures.delete(sessionId);
    return failure?.itemId === headId ? Math.max(0, failure.nextAttemptAt - now()) : 0;
  };

  const record = (sessionId: string, item: { id: string; scheduledTask?: object | undefined }, message: string) => {
    const failure = failures.get(sessionId);
    const count = (failure?.itemId === item.id ? failure.failures : 0) + 1;
    if (item.scheduledTask && count >= scheduledMaxAttempts) {
      failures.delete(sessionId);
      console.warn(`[message-queue] gave up on the scheduled prompt for ${sessionId} after ${count} attempts:`, message);
      return null;
    }
    const delayMs = retryDelayMs(count);
    failures.set(sessionId, { itemId: item.id, failures: count, nextAttemptAt: now() + delayMs });
    console.warn(`[message-queue] send to ${sessionId} failed (attempt ${count}):`, message);
    return delayMs;
  };

  return {
    backoffMs,
    record,
    clear: (sessionId: string) => { failures.delete(sessionId); },
    clearAll: () => { failures.clear(); },
    firstDelayMs: () => retryDelayMs(1),
  };
};
