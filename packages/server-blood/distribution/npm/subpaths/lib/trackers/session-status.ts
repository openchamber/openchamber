import { binding } from '../../native.js';
import { hasProperties } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/trackers/session-status.js';
import type { TrackerProviderId, TrackerRuntimeEvent, TrackerSessionStatusRuntime } from './tracker-contract.js';

type State = { pending: TrackerRuntimeEvent[] } | { runtime: TrackerSessionStatusRuntime } | { none: true } | { failedAt: number };
type Hooks = { load: (id: string) => TrackerRuntimeEvent[]; forget: (id: string) => void; now: () => number; retryAfterMs: number; maxPending: number };
const dispatch = binding<(states: Map<string, State>, ids: readonly TrackerProviderId[], payload: TrackerRuntimeEvent, hooks: Hooks) => void>('trackers.dispatch');
export const createTrackerSessionStatus: typeof API.createTrackerSessionStatus = ({
  registry, now = Date.now, retryAfterMs = 30000, maxPending = 200, warn = (...args) => console.warn(...args),
}) => {
  const states = new Map<string, State>();
  async function start(id: string, pending: TrackerRuntimeEvent[]) {
    try {
      const status = (await registry.implementation(id))?.sessionStatus;
      if (!(status?.createRuntime instanceof Function)) {
        states.set(id, { none: true });
        return;
      }
      const { createRuntime } = status;
      const runtime = createRuntime();
      states.set(id, { runtime });
      for (const payload of pending) runtime.processPayload(payload);
    } catch (error) {
      states.set(id, { failedAt: now() });
      warn(`[trackers] ${id}: session status runtime did not start:`, hasProperties(error) ? error.message || error : error);
    }
  }
  const load = (id: string) => {
    const pending: TrackerRuntimeEvent[] = [];
    states.set(id, { pending });
    void start(id, pending);
    return pending;
  };
  const forget = (id: string) => {
    const state = states.get(id);
    states.delete(id);
    try { if (state && 'runtime' in state) state.runtime.stop?.(); }
    catch (error) { warn(`[trackers] ${id}: session status runtime did not stop:`, hasProperties(error) ? error.message || error : error); }
  };
  const hooks: Hooks = { load, forget, now, retryAfterMs, maxPending };
  return {
    processPayload(payload, { spaceId = null } = {}) { if (!spaceId) dispatch(states, registry.list(), payload, hooks); },
    forget,
  };
};
