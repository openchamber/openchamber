import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/trackers/session-status-runtime.js';
import type { TrackerRuntimeEvent } from './tracker-contract.js';

type Post = Parameters<typeof API.createSessionStatusRuntime>[0]['post'];
const read = binding<(payload: TrackerRuntimeEvent) => Parameters<Post>[0] | null>('trackers.sessionEvent');
export const createSessionStatusRuntime: typeof API.createSessionStatusRuntime = ({ post, label, warn = (...args) => console.warn(...args) }) => {
  let stopped = false;
  return {
    processPayload(payload) {
      const event = stopped ? null : read(payload);
      if (event) void post(event).catch(error => {
        warn(`[trackers] ${label}: failed to post the session ${event.kind} comment:`, error?.message || error);
      });
    },
    stop() { stopped = true; },
  };
};
