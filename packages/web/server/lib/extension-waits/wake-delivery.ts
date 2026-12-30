import { createMessageId } from '../dispatch-results/runtime.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { isBuiltIn } from './builtin-waits.js';
import { sourceOf } from './public-wait.js';
import type { Wait } from './wait-file.js';
import { buildWakeMessage, type WakingWait } from './wake-message.js';

type WaitTimer = ReturnType<typeof setTimeout>;
type Release = () => void;

export interface SyntheticWakePayload {
  id: string;
  text: string;
  description: string;
  metadata: ReturnType<typeof buildWakeMessage>['metadata'];
  delivery: 'steer';
  resume: true;
}

export interface WakeDeliveryOptions {
  maxFailures: number;
  quietMs: number;
  now: () => number;
  timers: { setTimeout: (callback: () => void, delay: number) => WaitTimer; clearTimeout: (timer: WaitTimer) => void };
  retryDelayMs: (failures: number) => number;
  isStopped: () => boolean;
  isConnected: () => boolean;
  isCurrent: (wait: Wait) => boolean;
  waitsOf: (sessionID: string) => Wait[];
  readArchiveState: (sessionID: string) => Promise<'active' | 'archived' | 'unknown'>;
  routeWake: (sessionID: string, wake: ReturnType<typeof buildWakeMessage>, deliveryKey: string) => Promise<boolean>;
  mutate: (apply: () => Release | null, sessionIDs?: string[]) => Promise<boolean>;
  drop: (ending: Wait[]) => Promise<Wait[]>;
  postSynthetic: (sessionID: string, body: SyntheticWakePayload) => Promise<void>;
  warn: (...args: unknown[]) => void;
}

const isObjectLike = (value: unknown): value is object =>
  value !== null && (typeof value === 'object' || typeof value === 'function');
const hasMessageField = (value: unknown): value is { message: unknown } => isObjectLike(value) && 'message' in value;
const hasStatusNumber = (value: unknown): value is { status: number } =>
  isObjectLike(value) && 'status' in value && typeof value.status === 'number';
export const isWakingWait = (wait: Wait): wait is Wait & WakingWait => Boolean(wait.wake);

export function createWakeDelivery({
  maxFailures,
  quietMs,
  now,
  timers,
  retryDelayMs,
  isStopped,
  isConnected,
  isCurrent,
  waitsOf,
  readArchiveState,
  routeWake,
  mutate,
  drop,
  postSynthetic,
  warn,
}: WakeDeliveryOptions) {
  const wakeTimers = new Map<string, WaitTimer>();
  const retryTimers = new Map<string, WaitTimer>();
  const delivering = new Set<string>();
  const deliveryFailures = new Map<string, number>();
  const rotatedConflicts = new Set<string>();

  const readyWake = (sessionID: string) => waitsOf(sessionID).filter(isWakingWait).find((wait) => !retryTimers.has(wait.id));

  const clearWakeTimer = (sessionID: string) => {
    const timer = wakeTimers.get(sessionID);
    if (timer) timers.clearTimeout(timer);
    wakeTimers.delete(sessionID);
  };

  const clearRetryTimer = (waitId: string) => {
    const timer = retryTimers.get(waitId);
    if (timer) timers.clearTimeout(timer);
    retryTimers.delete(waitId);
  };

  const arm = (sessionID: string, delayMs = quietMs) => {
    if (isStopped() || !readyWake(sessionID) || !isConnected()) return;
    clearWakeTimer(sessionID);
    const timer = timers.setTimeout(() => {
      wakeTimers.delete(sessionID);
      return deliver(sessionID).catch((error) => warn('[extension-waits] wake failed:', hasMessageField(error) ? error.message : error));
    }, Math.max(0, delayMs));
    timer.unref?.();
    wakeTimers.set(sessionID, timer);
  };

  const armIfIdle = (sessionID: string, delayMs = quietMs) => {
    if (!wakeTimers.has(sessionID)) arm(sessionID, delayMs);
  };

  const onRemoved = (removed: Wait[], sessionID: string) => {
    for (const wait of removed) {
      deliveryFailures.delete(wait.id);
      rotatedConflicts.delete(wait.id);
      clearRetryTimer(wait.id);
    }
    if (!readyWake(sessionID)) clearWakeTimer(sessionID);
    else armIfIdle(sessionID);
  };

  const retry = (wait: Wait, cause: string, status?: number): Promise<Wait[]> | undefined => {
    if (isStopped() || !isConnected() || !isCurrent(wait)) return undefined;
    const count = (deliveryFailures.get(wait.id) ?? 0) + 1;
    deliveryFailures.set(wait.id, count);
    if (count >= maxFailures) {
      const statusPart = status === undefined ? '' : ` status=${status}`;
      warn(
        `[extension-waits] giving up waking ${wait.sessionID} (waitId=${wait.id} messageID=${wait.wake?.messageID ?? 'none'}${statusPart} reason=delivery-failed at=${new Date(now()).toISOString()}): ${cause}`,
      );
      return drop([wait]);
    }
    clearRetryTimer(wait.id);
    const timer = timers.setTimeout(() => {
      retryTimers.delete(wait.id);
      return deliver(wait.sessionID).catch((error) => warn('[extension-waits] wake failed:', hasMessageField(error) ? error.message : error));
    }, retryDelayMs(count));
    timer.unref?.();
    retryTimers.set(wait.id, timer);
    return undefined;
  };

  const settle = (wait: Wait, ...ending: Wait[]) => drop(ending).catch((error) => {
    const detail = hasMessageField(error) ? String(error.message) : String(error);
    return retry(wait, `the wait could not be removed: ${detail}`);
  });

  const saveMessageId = async (wait: Wait & WakingWait, expected: string | null): Promise<string | null> => {
    const next = createMessageId(now());
    const changed = await mutate(() => {
      const { wake } = wait;
      if (!isCurrent(wait) || !wake || wake.messageID !== expected) return null;
      wake.messageID = next;
      return () => {
        if (wake.messageID === next) wake.messageID = expected;
      };
    });
    return changed && isCurrent(wait) && wait.wake.messageID === next ? next : null;
  };

  async function deliver(sessionID: string) {
    if (isStopped() || !isConnected() || delivering.has(sessionID)) return;
    const wait = readyWake(sessionID);
    if (!wait) return;
    delivering.add(sessionID);
    try {
      await attemptWake(wait);
    } finally {
      delivering.delete(sessionID);
      armIfIdle(sessionID);
    }
  }

  async function attemptWake(wait: Wait & WakingWait) {
    const { sessionID } = wait;
    const archive = await readArchiveState(sessionID).catch(() => 'unknown');
    if (!isCurrent(wait)) return undefined;
    if (archive === 'unknown') return retry(wait, 'could not read the session archive state');
    if (archive === 'archived') return settle(wait, ...waitsOf(sessionID));
    const message = buildWakeMessage(wait, sourceOf(wait), isBuiltIn(wait) ? wait.type : null);
    try {
      if (await routeWake(sessionID, message, wait.id)) return settle(wait, wait);
    } catch (error) {
      const detail = hasMessageField(error) ? String(error.message) : String(error);
      return retry(wait, detail, hasStatusNumber(error) ? error.status : undefined);
    }
    if (!wait.wake.messageID) {
      try {
        if (!await saveMessageId(wait, null)) return undefined;
      } catch (error) {
        const detail = hasMessageField(error) ? String(error.message) : String(error);
        return retry(wait, `the wake could not be saved: ${detail}`);
      }
    }
    const currentMessageId = wait.wake.messageID;
    if (!currentMessageId) return undefined;
    try {
      const outcome = await sendSyntheticWithConflictRecovery(currentMessageId, {
        now,
        isCurrent: () => isCurrent(wait),
        send: (id) => postSynthetic(sessionID, { id, ...message, delivery: 'steer', resume: true }),
        rotateId: rotatedConflicts.has(wait.id)
          ? undefined
          : async (conflictingId) => {
            const replacement = await saveMessageId(wait, conflictingId);
            if (replacement) rotatedConflicts.add(wait.id);
            return replacement;
          },
        onConflict: (event) => warn(formatSyntheticConflictWarning('extension-waits', { sessionID, entityId: wait.id }, event)),
      });
      if (outcome === 'aborted') return undefined;
    } catch (error) {
      const status = hasStatusNumber(error) ? error.status : undefined;
      if (status === 404) {
        warn(
          `[extension-waits] dropping wake (waitId=${wait.id} sessionID=${sessionID} messageID=${wait.wake.messageID ?? currentMessageId} status=404 reason=session-not-found at=${new Date(now()).toISOString()})`,
        );
        return settle(wait, wait);
      }
      const detail = hasMessageField(error) ? String(error.message) : String(error);
      return retry(wait, detail, status);
    }
    return settle(wait, wait);
  }

  const resetFailures = () => {
    deliveryFailures.clear();
    for (const waitId of retryTimers.keys()) clearRetryTimer(waitId);
  };

  const stop = () => {
    for (const timer of wakeTimers.values()) timers.clearTimeout(timer);
    wakeTimers.clear();
    for (const waitId of retryTimers.keys()) clearRetryTimer(waitId);
  };

  return { arm, armIfIdle, onRemoved, resetFailures, stop };
}
