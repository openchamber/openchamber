import { binding } from '../../native.js';
import { isSessionNotFound, type SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { isRecord, hasProperties } from '../shared/object-guards.js';
import type { SessionGoal } from '../../../contracts/lib/session-goal/runtime.js';
import type * as API from '../../../contracts/lib/session-goal/interruption.js';
export type * from '../../../contracts/lib/session-goal/interruption.js';

export const createGoalPersistence: typeof API.createGoalPersistence = (save, update) =>
  async (id, directory, goal, guard) => {
    if (!('update' in goal) && !guard) return save(id, { openchamber: { goal } }, { directory });
    const result = await update(id, current => {
      const next = 'update' in goal ? goal.update(current) : guard?.(current) && goal;
      return next ? { openchamber: { goal: next } } : null;
    }, { directory });
    return result.changed;
  };
export const announceGoalPatch: typeof API.announceGoalPatch = (patch, notify) => {
  if (!isRecord(patch?.openchamber) || !('goal' in patch.openchamber)) return;
  void notify().catch(error => {
    console.warn('[session-goal] could not arm after a goal change:', (hasProperties(error) ? error.message : undefined) ?? error);
  });
};
export const announcingGoalPatches: typeof API.announcingGoalPatches = (update, notify) =>
  async (id, decide, options = {}) => {
    let patch: SessionMetadata | null = null;
    const result = await update(id, current => {
      patch = decide(current);
      return patch;
    }, options);
    if (result.changed) announceGoalPatch(patch, () => notify(id, options.directory ?? '', result.metadata));
    return result;
  };

type Pending = { goalId: string | null; running: boolean; timer?: NodeJS.Timeout; run: () => Promise<void> };
type Queue = Map<string, Pending>;
type State = { ticks: Map<string, API.GoalTick>; busy: Set<string>; stops: Set<string>; superseded: Set<string>; rollbacks: Queue };
const signal = binding<(state: State, id: string, event: 'pause' | 'change' | 'busy' | 'idle', goal?: SessionGoal | null) =>
  'retry' | 'cancel' | undefined>('core.goalSignal');
const change = binding<(current: SessionGoal | null, written: SessionGoal | null, reason?: string) =>
  SessionGoal | null>('core.goalInterrupt');
const rollback = binding<(tick: API.GoalTick, sent: boolean) => boolean>('core.goalReservation');
export const createGoalInterruptions: typeof API.createGoalInterruptions = ({
  persistSessionGoal, parseGoalMetadata, recheckMs, onSettled,
}) => {
  const state: State = { ticks: new Map(), busy: new Set(), stops: new Set(), superseded: new Set(), rollbacks: new Map() };
  const pauses: Queue = new Map();
  let stopped = false;
  function cancel(queue: Queue, id: string) {
    clearTimeout(queue.get(id)?.timer);
    queue.delete(id);
  }
  function persist(queue: Queue, id: string, directory: string, written: SessionGoal | null, reason?: string) {
    cancel(queue, id);
    const save = persistSessionGoal;
    if (!save) return;
    const pending: Pending = {
      running: false, goalId: written?.id ?? null,
      async run() {
        pending.running = true;
        try {
          await save(id, directory, {
            update: metadata => queue.get(id) === pending ? change(parseGoalMetadata({ metadata }), written, reason) : null,
          });
        } catch (error) {
          const label = written ? 'continuation accounting rollback failed' : `pause after ${reason} failed`;
          console.warn(`[session-goal] ${label}:`, error instanceof Error ? error.message : error);
          if (queue.get(id) !== pending) return;
          if (stopped || isSessionNotFound(error)) return cancel(queue, id);
          pending.running = false;
          pending.timer = setTimeout(pending.run, recheckMs).unref();
          return;
        }
        if (queue.get(id) !== pending) return;
        cancel(queue, id);
        if (!stopped) onSettled(id);
      },
    };
    queue.set(id, pending);
    void pending.run();
  }
  return {
    pause(id, directory, reason) {
      signal(state, id, 'pause');
      persist(pauses, id, directory, null, reason);
    },
    async sendReserved({ sessionId, directory, written, attempt, confirmTail, isCurrent, send }) {
      let sent = false;
      try {
        if (!await confirmTail() || !isCurrent()) return;
        sent = true;
        await send();
      } finally {
        if (rollback(attempt, sent)) persist(state.rollbacks, sessionId, directory, written);
      }
    },
    notifyGoalChanged(id, goal) {
      const action = signal(state, id, 'change', goal);
      if (action === 'cancel') cancel(state.rollbacks, id);
      if (action === 'retry') {
        const pending = state.rollbacks.get(id);
        clearTimeout(pending?.timer);
        void pending?.run();
      }
    },
    notifyStatus(id, type) { if (type === 'busy' || type === 'idle') signal(state, id, type); },
    isSupersededStop: id => state.superseded.delete(id),
    cancelPause: id => cancel(pauses, id),
    hasPending: id => pauses.has(id) || state.rollbacks.has(id),
    startTick: (id, tick) => state.ticks.set(id, tick),
    finishTick: id => state.ticks.delete(id),
    stop() {
      stopped = true;
      for (const queue of [pauses, state.rollbacks]) for (const id of queue.keys()) cancel(queue, id);
      for (const collection of Object.values(state)) collection.clear();
    },
  };
};
