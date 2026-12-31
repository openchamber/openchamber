import { binding } from '../../native.js';
import type { createStartRetrySchedule as Create } from '../../../contracts/lib/opencode/start-retry.js';

type Retry = { canRestart: Parameters<typeof Create>[0]['canRestart']; timer?: NodeJS.Timeout; step: number; pending: boolean };
const advance = binding<{
  (state: Retry, action: 'bootstrap'): number;
  (state: Retry, action: 'reset' | 'started' | 'restart', cause?: unknown): number | null | undefined;
}>('core.retryStart');

export const createStartRetrySchedule: typeof Create = ({ canRestart, restart }) => {
  const state: Retry =
    { canRestart, step: 0, pending: false };
  function schedule(run: () => void, delay: number) {
    console.log(`Retrying OpenCode startup in ${delay / 1000}s...`);
    const timer = setTimeout(run, delay);
    timer.unref?.();
    return timer;
  }
  function cancel() {
    clearTimeout(state.timer);
    delete state.timer;
  }
  return {
    reset() { advance(state, 'reset'); cancel(); },
    bootstrapFailed(run) { schedule(run, advance(state, 'bootstrap')); return true; },
    bootstrapRetryStarted() { advance(state, 'started'); },
    restartFailed(cause) {
      const delay = advance(state, 'restart', cause);
      if (delay === null) return cancel();
      if (delay === undefined) return;
      state.timer = schedule(() => {
        delete state.timer;
        if (canRestart()) restart();
      }, delay);
    },
  };
};
