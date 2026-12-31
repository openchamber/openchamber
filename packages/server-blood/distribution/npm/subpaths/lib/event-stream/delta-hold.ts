import { createDeltaCoalescer } from './delta-coalescer.js';
import type { createDeltaHold as Create } from '../../../contracts/lib/event-stream/delta-hold.js';

export const DELTA_HOLD_QUERY_PARAM = 'deltas';
export const REASONING_QUERY_PARAM = 'reasoning';
export const DELTA_HOLD_HEADER = 'x-openchamber-deltas';
export const DELTA_HOLD_VISIBLE = 'visible';
export const DELTA_HOLD_MAX_MS = 1000;

export const createDeltaHold: typeof Create = ({ emit, windowMs = DELTA_HOLD_MAX_MS, reasoningLive = true, now = Date.now }) => {
  const queue = createDeltaCoalescer({ emit, windowMs });
  let next = -Infinity;
  let timer: NodeJS.Timeout | undefined;
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    queue.flush();
  }
  function release() {
    next = now() + 40;
    flush();
  }
  return {
    flush,
    push(event, visibility) {
      queue.push(event);
      if (visibility === 'now') return flush();
      if (visibility !== 'reasoning' || !reasoningLive || timer) return;
      const delay = next - now();
      if (delay <= 0) return release();
      timer = setTimeout(release, delay);
    },
    setReasoningLive(live) {
      reasoningLive = live;
      if (live) release();
    },
  };
};
