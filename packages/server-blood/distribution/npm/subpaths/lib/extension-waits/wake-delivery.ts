import { binding } from '../../native.js';
import { hasProperties, isNumber } from '../shared/object-guards.js';
import { createMessageId } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { sourceOf } from './public-wait.js';
import { buildWakeMessage, type WakingWait } from './wake-message.js';
import type { Wait } from './wait-file.js';
import type * as API from '../../../contracts/lib/extension-waits/wake-delivery.js';
export type { SyntheticWakePayload, WakeDeliveryOptions } from '../../../contracts/lib/extension-waits/wake-delivery.js';

type Waking = Wait & WakingWait;
type Timers = Map<string, ReturnType<typeof setTimeout>>;
const ready = binding<(rows: Wait[], retries: Timers) => Waking | undefined>('waits.ready');
const retryCount = binding<(row: Wait, deps: API.WakeDeliveryOptions, failures: Map<string, number>) =>
  number | undefined | null>('waits.retry');
const swap = binding<(wake: Wait['wake'], expected: string | null, next: string | null) => boolean>('waits.swap');
const detail = <T>(error: T) => hasProperties(error) && 'message' in Object(error) ? error.message : error;
const statusOf = <T>(error: T) => hasProperties(error) && isNumber(error.status) ? error.status : undefined;
export const isWakingWait: typeof API.isWakingWait = (row): row is Waking => !!row.wake;
export const createWakeDelivery: typeof API.createWakeDelivery = options => {
  const { quietMs, now, timers, retryDelayMs, isStopped, isConnected, isCurrent, waitsOf, readArchiveState,
    routeWake, mutate, drop, postSynthetic, warn } = options;
  const scheduled: Timers = new Map();
  const retries: Timers = new Map();
  const active = new Set<string>();
  const failures = new Map<string, number>();
  const rotated = new Set<string>();
  const next = (session: string) => ready(waitsOf(session), retries);
  function clear(map: Timers, key: string) {
    const timer = map.get(key);
    if (timer) timers.clearTimeout(timer);
    map.delete(key);
  }
  function schedule(map: Timers, key: string, session: string, delay: number) {
    const timer = timers.setTimeout(() => {
      map.delete(key);
      return deliver(session).catch(error => warn('[extension-waits] wake failed:', detail(error)));
    }, delay);
    timer.unref?.();
    map.set(key, timer);
  }
  function arm(session: string, delay = quietMs) {
    if (isStopped() || !next(session) || !isConnected()) return;
    clear(scheduled, session);
    schedule(scheduled, session, session, Math.max(0, delay));
  }
  function armIfIdle(session: string, delay = quietMs) {
    if (!scheduled.has(session)) arm(session, delay);
  }
  function retry(row: Wait, reason: string, status?: number) {
    const count = retryCount(row, options, failures);
    if (count === undefined) return;
    if (count === null) {
      const code = status === undefined ? '' : ` status=${status}`;
      warn(`[extension-waits] giving up waking ${row.sessionID} (waitId=${row.id} messageID=${row.wake?.messageID ?? 'none'}${code} reason=delivery-failed at=${new Date(now()).toISOString()}): ${reason}`);
      return drop([row]);
    }
    clear(retries, row.id);
    schedule(retries, row.id, row.sessionID, retryDelayMs(count));
  }
  function settle(row: Wait, rows: Wait[]) {
    return drop(rows).catch(error => retry(row, `the wait could not be removed: ${String(detail(error))}`));
  }
  async function save(row: Waking, expected: string | null) {
    const id = createMessageId(now());
    const changed = await mutate(() => {
      const wake = row.wake;
      if (!isCurrent(row) || !swap(wake, expected, id)) return null;
      return () => { swap(wake, id, expected); };
    });
    return changed && isCurrent(row) && row.wake.messageID === id ? id : null;
  }
  async function attempt(row: Waking) {
    const session = row.sessionID;
    const archive = await readArchiveState(session).catch(() => 'unknown');
    if (!isCurrent(row)) return;
    if (archive === 'unknown') return retry(row, 'could not read the session archive state');
    if (archive === 'archived') return settle(row, [...waitsOf(session)]);
    const message = buildWakeMessage(row, sourceOf(row), row.guestId === null ? row.type : null);
    try {
      if (await routeWake(session, message, row.id)) return settle(row, [row]);
    } catch (error) { return retry(row, String(detail(error)), statusOf(error)); }
    if (!row.wake.messageID) {
      try { if (!await save(row, null)) return; }
      catch (error) { return retry(row, `the wake could not be saved: ${String(detail(error))}`); }
    }
    const initial = row.wake.messageID;
    if (!initial) return;
    try {
      const outcome = await sendSyntheticWithConflictRecovery(initial, {
        now, isCurrent: () => isCurrent(row),
        send: id => postSynthetic(session, { id, ...message, delivery: 'steer', resume: true }),
        rotateId: rotated.has(row.id) ? undefined : async previous => {
          const replacement = await save(row, previous);
          if (replacement) rotated.add(row.id);
          return replacement;
        },
        onConflict: event => warn(formatSyntheticConflictWarning('extension-waits', { sessionID: session, entityId: row.id }, event)),
      });
      if (outcome === 'aborted') return;
    } catch (error) {
      const code = statusOf(error);
      if (code !== 404) return retry(row, String(detail(error)), code);
      warn(`[extension-waits] dropping wake (waitId=${row.id} sessionID=${session} messageID=${row.wake.messageID ?? initial} status=404 reason=session-not-found at=${new Date(now()).toISOString()})`);
    }
    return settle(row, [row]);
  }
  async function deliver(session: string) {
    if (isStopped() || !isConnected() || active.has(session)) return;
    const row = next(session);
    if (!row) return;
    active.add(session);
    try { await attempt(row); }
    finally { active.delete(session); armIfIdle(session); }
  }
  return {
    arm, armIfIdle,
    onRemoved(rows, session) {
      for (const row of rows) {
        failures.delete(row.id);
        rotated.delete(row.id);
        clear(retries, row.id);
      }
      if (next(session)) armIfIdle(session);
      else clear(scheduled, session);
    },
    resetFailures() {
      failures.clear();
      for (const key of retries.keys()) clear(retries, key);
    },
    stop() {
      for (const timer of scheduled.values()) timers.clearTimeout(timer);
      scheduled.clear();
      for (const key of retries.keys()) clear(retries, key);
    },
  };
};
