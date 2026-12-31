import { binding } from '../../native.js';
import type { createSyncScheduler as Factory, ScheduleTimer } from '../../../contracts/lib/account-sync/scheduler.js';
import type { SyncStatusSnapshot } from '../../../contracts/lib/account-sync/status.js';
import type { DirtyHint, SyncAdapter } from '../../../contracts/lib/account-sync/contracts.js';

type Rounds = Map<string, 'full' | 'pull-only'>;
type State = {
  adapters: Map<string, SyncAdapter>;
  uploads: Map<string, { firstAt: number; at: number; immediate: boolean }>;
  pulls: Map<string, number>;
  idleSince: number | null;
  backoff: number;
  lastFull: number;
  now: () => number;
};
const dirty = binding<(state: State, name: string, hint?: DirtyHint) => boolean>('account.markDirty');
const delay = binding<(state: State) => number>('account.nextWake');
const due = binding<(state: State, idle: boolean) => Rounds>('account.rounds');
const retry = binding<(state: State, rounds: Rounds, statuses: SyncStatusSnapshot['namespaces']) => void>('account.retry');
const timer: ScheduleTimer = (run, ms) => {
  const handle = setTimeout(run, ms);
  return () => clearTimeout(handle);
};
export const createSyncScheduler: typeof Factory = options => {
  const { now = Date.now, schedule = timer } = options;
  const state: State = {
    adapters: new Map(options.adapters.map(adapter => [adapter.namespace, adapter])),
    uploads: new Map(), pulls: new Map(), idleSince: null, backoff: 0, lastFull: 0, now,
  };
  let running = false;
  let stopped = true;
  let cancel: (() => void) | undefined;
  function arm() {
    if (stopped) return;
    cancel?.();
    cancel = schedule(() => { void tick(); }, delay(state));
  }
  async function tick() {
    if (stopped || running) return;
    running = true;
    try {
      const rounds = due(state, options.isIdle());
      for (const [name, mode] of rounds) {
        if (stopped) break;
        state.pulls.delete(name);
        if (mode === 'full') state.uploads.delete(name);
        await options.engine.syncNamespace(name, mode);
      }
      if (rounds.size) retry(state, rounds, options.engine.status().namespaces);
    } finally {
      running = false;
      arm();
    }
  }
  return {
    start() { stopped = false; state.lastFull = 0; arm(); },
    stop() { stopped = true; cancel?.(); cancel = undefined; },
    markDirty(name, hint) { if (dirty(state, name, hint)) arm(); },
    requestPull(name) {
      for (const target of name ? [name] : state.adapters.keys()) state.pulls.set(target, now());
      arm();
    },
  };
};
