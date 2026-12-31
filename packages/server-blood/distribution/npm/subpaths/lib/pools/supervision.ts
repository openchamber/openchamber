import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { isNumber, isRecord, isString } from '../shared/object-guards.js';
import { progressEvents, PROVIDER_TIMEOUT, type Probe } from '../watch/provider.js';
import type { Pool, Attempt } from './contracts.js';
import type * as API from '../../../contracts/lib/pools/supervision.js';
export type { PoolEvents } from '../../../contracts/lib/pools/supervision.js';

type Watch = {
  poolId: string; fence: string; at: number; local?: string; session?: string;
  timer?: ReturnType<typeof setTimeout> | undefined;
};
const minute = 60000;
const address = (session: string, node?: string | null) => node ? `${node}:${session}` : session;
type Probing = { probes: boolean; timeout: number };
const stall = binding<(pool: Pool, entry: Watch, now: number, busy: boolean, pid: number, id: typeof createMessageId,
  probe: Probe, probing: Probing) => boolean | number | string>('pools.stall');
const revived = binding<(pool: Pool, entry: Watch) => boolean>('pools.revived');
const checkpoint = binding<(pool: Pool, attempts: Map<string, Watch>, discard: boolean) => boolean>('pools.checkpoint');
export const recordReport: typeof API.recordReport = binding<typeof API.recordReport>('pools.record');
export const createSupervision: typeof API.createSupervision = ({ events, update, wake, runsCommand, unanswered, interrupt }) => {
  const probing = { probes: !!unanswered, timeout: PROVIDER_TIMEOUT };
  const attempts = new Map<string, Watch>();
  const sessions = new Map<string, Watch>();
  let unsubscribe: (() => void) | undefined;
  function arm(entry: Watch, due: number) {
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      if (entry.at + PROVIDER_TIMEOUT > Date.now()) return arm(entry, entry.at + PROVIDER_TIMEOUT);
      const { local } = entry;
      if (!local || !runsCommand) return check(entry, false);
      void runsCommand(local).catch(() => true).then(async busy => {
        const probe = !busy && await unanswered?.(local).catch(() => 'busy' as const);
        if (attempts.get(entry.fence) === entry && !entry.timer) check(entry, busy || probe === 'busy', probe);
      });
    }, Math.max(0, due - Date.now()));
    entry.timer.unref?.();
  }
  function check(entry: Watch, busy: boolean, probe: Probe = false) {
    const now = Date.now();
    let directory: string | undefined;
    try {
      const changed = update(entry.poolId, pool => {
        const result = stall(pool, entry, now, busy, process.pid, createMessageId, probe, probing);
        if (isNumber(result)) arm(entry, result);
        if (isString(result)) directory = result;
        return isString(result) || result === true;
      });
      if (changed && directory && entry.local) {
        arm(entry, now + 2 * minute);
        void interrupt?.(directory, entry.local);
      } else if (changed) wake();
    } catch {
      if (!entry.timer) arm(entry, now + minute);
    }
  }
  function progress(entry: Watch) {
    entry.at = Date.now();
    if (entry.timer) return;
    update(entry.poolId, pool => revived(pool, entry));
    if (!entry.timer) arm(entry, entry.at + PROVIDER_TIMEOUT);
  }
  function stop(fence: string) {
    const entry = attempts.get(fence);
    if (!entry) return;
    clearTimeout(entry.timer);
    attempts.delete(fence);
    if (entry.session && sessions.get(entry.session) === entry) sessions.delete(entry.session);
    if (!sessions.size) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  }
  return {
    stop,
    watch(poolId, attempt) {
      const { fence, sessionId, placed } = attempt;
      let entry = attempts.get(fence);
      if (!entry) {
        const at = attempt.progressAt ?? attempt.claimedAt ?? Date.now();
        entry = { poolId, fence, at };
        attempts.set(fence, entry);
        if (attempt.stallAt === undefined || attempt.stallAt < at) arm(entry, at + PROVIDER_TIMEOUT);
      }
      if (!sessionId) return;
      entry.session = address(sessionId, placed?.nodeId);
      if (!placed) entry.local = sessionId;
      sessions.set(entry.session, entry);
      unsubscribe ??= events?.subscribeEvent(({ spaceId, nodeId, payload }) => {
        if (spaceId || !isRecord(payload) || !isString(payload.type)) return;
        if (!progressEvents.has(payload.type) && payload.type !== 'session.usage.updated') return;
        if (!isRecord(payload.data) || !isString(payload.data.sessionID)) return;
        const current = sessions.get(address(payload.data.sessionID, nodeId));
        if (current) progress(current);
      }, { remotes: true });
    },
    reported(fence) {
      const entry = attempts.get(fence);
      if (!entry) return;
      clearTimeout(entry.timer);
      entry.timer = undefined;
      progress(entry);
    },
    checkpoint(pool) { checkpoint(pool, attempts, false); },
    discardStale: pool => checkpoint(pool, attempts, true),
    shutdown() { for (const fence of attempts.keys()) stop(fence); },
  };
};
