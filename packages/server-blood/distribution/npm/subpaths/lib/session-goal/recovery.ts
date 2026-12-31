import { binding } from '../../native.js';
import { isRecord } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/session-goal/recovery.js';
import type { JsonValue } from '../shared/json-values.js';
export type * from '../../../contracts/lib/session-goal/recovery.js';

const resume = binding<(options: API.GoalRecoveryOptions, rows: JsonValue[], signal: AbortSignal) => void>('core.goalResume');
export const createGoalRecovery: typeof API.createGoalRecovery = options => {
  const { canRun, fetchSessions, warn } = options;
  let pending: AbortController | undefined;
  let retry: NodeJS.Timeout | undefined;
  function cancel() {
    pending?.abort();
    pending = undefined;
    clearTimeout(retry);
    retry = undefined;
  }
  async function attempt(signal: AbortSignal, n: number) {
    if (signal.aborted || !canRun()) return;
    let rows: JsonValue[];
    try {
      const page = await fetchSessions({ parentID: 'null', archived: 'false', order: 'desc', limit: '50' }, signal);
      const data = isRecord(page) ? page.data : page;
      if (!Array.isArray(data)) throw new Error('Unexpected session list payload');
      rows = data;
    } catch (error) {
      if (signal.aborted || !canRun()) return;
      warn('[session-goal] recovery: session list failed:', error);
      if (n < 6) retry = setTimeout(() => { retry = undefined; void attempt(signal, n + 1); }, 1000 * 2 ** n).unref();
      return;
    }
    resume(options, rows, signal);
  }
  return {
    cancel,
    async recover() {
      cancel();
      if (!canRun()) return;
      pending = new AbortController();
      await attempt(pending.signal, 0);
    },
  };
};
