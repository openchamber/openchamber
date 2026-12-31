import { binding } from '../../native.js';
import { postLinearSessionStatus } from './status.js';
import type { createLinearSessionStatusRuntime as Create } from '../../../contracts/lib/linear/status-runtime.js';
const event = binding<(payload: Parameters<ReturnType<typeof Create>['processPayload']>[0]) => { kind: 'failure' | 'completed'; sessionId: string } | null>('linear.event');
export const createLinearSessionStatusRuntime: typeof Create = () => {
  let stopped = false;
  return {
    processPayload(payload) {
      const input = !stopped && event(payload);
      if (input) void postLinearSessionStatus(input).catch(error => console.warn(`[linear] failed to post session ${input.kind} comment:`, error?.message || error));
    },
    stop() { stopped = true; },
  };
};
