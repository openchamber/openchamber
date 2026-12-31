import { createMessageId } from '../dispatch-results/message.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { Attempt, Item, Pool, Report } from './contracts.js';
import { shownId } from './names.js';
import { coordinatorTask } from './coordinator.js';
import { progressEvents, PROVIDER_TIMEOUT, type Probe } from '../watch/provider.js';

const MINUTE = 60_000;
const QUIET = 15 * MINUTE;
const quietFor = (stalls = 0) => QUIET * 2 ** Math.min(stalls, 3);

export function memberStall(pool: Pool, item: Item, attempt: Attempt, since: number, now: number, words?: string) {
  const where = attempt.placed?.name ?? (attempt.sessionId ? 'local' : 'pending placement');
  const worker = attempt.sessionId ?? 'awaiting admission';
  const resolve = attempt.report ? '' : ` If the worker cannot continue, squad.resolve with squad:{key:"${item.key}",attempt:${item.attempts},decision:"retry" or "cancel",reason} stops it.`;
  pool.outbox.push({ id: createMessageId(now), key: item.key, kind: 'stall',
    text: `Squad ${shownId(pool.poolId)}, task ${item.key} on ${where} (${worker}): no observed progress for ${Math.floor((now - since) / MINUTE)} minutes. Check squad.status and the worker before intervening. A long command or lost connection can explain the silence. The claim remains active.${resolve}${words ? ` Its last words: "${words}".` : ''}` });
}

export type PoolEvents = Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
interface Options {
  interrupt: (directory: string, sessionId: string) => Promise<void>;
  events: PoolEvents | undefined;
  update: (id: string, change: (pool: Pool) => boolean) => boolean;
  wake: () => void;
  runsCommand?: ((sessionId: string) => Promise<boolean>) | undefined;
  unanswered?: ((sessionId: string) => Promise<Probe>) | undefined;
}

export function recordReport(attempt: Attempt, report: Report) {
  attempt.progressAt = Date.now();
  delete attempt.stallAt;
  if (report.state === 'waiting') {
    const previous = attempt.updates?.at(-1)?.waitingOn;
    if (report.waitOver || (previous?.length && report.waitingOn?.length && !previous.some(id => report.waitingOn?.includes(id)))) {
      delete attempt.waitSince;
      delete attempt.lastOutputAt;
    }
    attempt.waitSince ??= attempt.progressAt;
  } else {
    delete attempt.waitSince;
    delete attempt.lastOutputAt;
  }
}

interface Watch {
  poolId: string;
  fence: string;
  session?: string;
  local?: string;
  at: number;
  timer?: ReturnType<typeof setTimeout> | undefined;
}

const sessionKey = (id: string, node?: string | null) => node ? `${node}:${id}` : id;
const waiting = (attempt: Attempt) => !attempt.report && attempt.waitSince !== undefined && attempt.updates?.at(-1)?.state === 'waiting';

export function createSupervision({ events, update, wake, runsCommand, unanswered, interrupt }: Options) {
  const attempts = new Map<string, Watch>();
  const sessions = new Map<string, Watch>();
  let unsubscribe: (() => void) | undefined;

  function arm(entry: Watch, due: number) {
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      if (entry.at + PROVIDER_TIMEOUT > Date.now()) return arm(entry, entry.at + PROVIDER_TIMEOUT);
      const { local } = entry;
      if (!local || !runsCommand) return alert(entry, false);
      void runsCommand(local).catch(() => true).then(async busy => {
        const probe = !busy && await unanswered?.(local).catch(() => 'busy' as const);
        if (attempts.get(entry.fence) === entry && !entry.timer) alert(entry, busy || probe === 'busy', probe);
      });
    }, Math.max(0, due - Date.now()));
    entry.timer.unref?.();
  }

  function alert(entry: Watch, busy: boolean, stalled: Probe = false) {
    const now = Date.now();
    let directory: string | undefined;
    try {
      const changed = update(entry.poolId, pool => {
        const item = pool.tasks.find(task => task.attempt?.fence === entry.fence);
        const attempt = item?.attempt;
        if (!item || !attempt || attempt.delivered || pool.pid !== process.pid ||
          (pool.state !== 'running' && pool.state !== 'paused')) return false;
        entry.at = Math.max(entry.at, attempt.progressAt ?? 0);
        if (pool.state === 'paused') {
          arm(entry, now + QUIET);
          return false;
        }
        if (attempt.parked || (waiting(attempt) && attempt.updates?.at(-1)?.waitingOn?.length)) return false;
        if (busy || stalled === 'retry' || stalled === 'busy') {
          if (busy && unanswered) entry.at = now;
          arm(entry, now + MINUTE);
          return false;
        }
        if (stalled && attempt.admitted && !attempt.report && !attempt.resolution && now - entry.at >= PROVIDER_TIMEOUT) {
          attempt.providerStall ??= { ...stalled, since: Math.max(entry.at, stalled.since) };
          directory = pool.directory;
          return true;
        }
        if (attempt.providerStall) return false;
        if (waiting(attempt)) {
          arm(entry, now + MINUTE);
          return false;
        }
        if (attempt.stallAt !== undefined && entry.at - attempt.stallAt > quietFor(attempt.stalls)) delete attempt.stalls;
        const deadline = entry.at + quietFor(attempt.stalls);
        if (deadline > now) {
          arm(entry, Math.min(deadline, now + MINUTE));
          return false;
        }
        if (attempt.stallAt !== undefined && attempt.stallAt >= entry.at) return false;
        attempt.stallAt = now;
        attempt.stalls = (attempt.stalls ?? 0) + 1;
        attempt.progressAt = entry.at;
        if (item === coordinatorTask(pool)) {
          const where = attempt.placed?.name ?? (attempt.sessionId ? 'local' : 'pending placement');
          pool.outbox.push({ id: createMessageId(now), key: item.key, kind: 'stall',
            text: `Squad ${shownId(pool.poolId)}: coordinator silent on ${where} for ${Math.floor((now - entry.at) / MINUTE)} minutes. The claim remains active. Check squad.status before intervening.` });
          return true;
        }
        memberStall(pool, item, attempt, entry.at, now);
        return true;
      });
      if (changed && directory && entry.local) {
        arm(entry, now + 2 * MINUTE);
        void interrupt(directory, entry.local);
      } else if (changed) wake();
    } catch {
      if (!entry.timer) arm(entry, now + MINUTE);
    }
  }

  function progress(entry: Watch) {
    entry.at = Date.now();
    if (!entry.timer) update(entry.poolId, pool => {
      const manager = coordinatorTask(pool);
      const attempt = manager?.attempt;
      if (!attempt || attempt.fence !== entry.fence || attempt.stallAt === undefined) return false;
      attempt.progressAt = entry.at;
      delete attempt.stallAt;
      pool.outbox = pool.outbox.filter(n => n.kind !== 'stall' || n.key !== manager.key);
      return true;
    });
    if (!entry.timer) arm(entry, entry.at + PROVIDER_TIMEOUT);
  }

  function watch(poolId: string, attempt: Attempt) {
    const { fence, sessionId, placed } = attempt;
    let entry = attempts.get(fence);
    if (!entry) {
      const at = attempt.progressAt ?? attempt.claimedAt ?? Date.now();
      entry = { poolId, fence, at };
      attempts.set(fence, entry);
      if (attempt.stallAt === undefined || attempt.stallAt < at) arm(entry, at + PROVIDER_TIMEOUT);
    }
    if (!sessionId) return;
    entry.session = sessionKey(sessionId, placed?.nodeId);
    if (!placed) entry.local = sessionId;
    sessions.set(entry.session, entry);
    unsubscribe ??= events?.subscribeEvent(({ payload, nodeId, spaceId }) => {
      if (spaceId || !isRecord(payload) || !isString(payload.type) || !(progressEvents.has(payload.type) || payload.type === 'session.usage.updated') ||
        !isRecord(payload.data) || !isString(payload.data.sessionID)) return;
      const current = sessions.get(sessionKey(payload.data.sessionID, nodeId));
      if (current) progress(current);
    }, { remotes: true });
  }

  function reported(fence: string) {
    const entry = attempts.get(fence);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    progress(entry);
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

  function checkpoint(pool: Pool) {
    for (const { attempt } of pool.tasks) {
      if (!attempt) continue;
      const entry = attempts.get(attempt.fence);
      if (entry && entry.at > (attempt.progressAt ?? attempt.claimedAt ?? 0)) attempt.progressAt = entry.at;
    }
  }

  function discardStale(pool: Pool) {
    if (!pool.outbox.some(note => note.kind === 'stall')) return false;
    checkpoint(pool);
    const before = pool.outbox.length;
    pool.outbox = pool.outbox.filter(note => {
      if (note.kind !== 'stall') return true;
      const attempt = pool.tasks.find(task => task.key === note.key)?.attempt;
      if (attempt?.silentEnd) return true;
      return attempt && !waiting(attempt) && !attempt.delivered && attempt.stallAt !== undefined && attempt.stallAt >= (attempt.progressAt ?? 0);
    });
    return before !== pool.outbox.length;
  }

  return { watch, reported, stop, checkpoint, discardStale, shutdown() { for (const fence of attempts.keys()) stop(fence); } };
}
