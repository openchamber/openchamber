import { createDeltaCoalescer } from './delta-coalescer.js';
import type { DeltaVisibility } from './delta-visibility.js';
import type { StreamEvent } from './contracts.js';

export const DELTA_HOLD_QUERY_PARAM = 'deltas';
export const REASONING_QUERY_PARAM = 'reasoning';
export const DELTA_HOLD_HEADER = 'x-openchamber-deltas';
export const DELTA_HOLD_VISIBLE = 'visible';
export const DELTA_HOLD_MAX_MS = 1000;
const LIVE_REASONING_GAP_MS = 40;

interface DeltaHoldOptions {
  emit: (event: StreamEvent) => void;
  windowMs?: number;
  reasoningLive?: boolean;
  now?: () => number;
}

export const createDeltaHold = ({ emit, windowMs = DELTA_HOLD_MAX_MS, reasoningLive = true, now = Date.now }: DeltaHoldOptions) => {
  const coalescer = createDeltaCoalescer({ emit, windowMs });
  let showsReasoning = reasoningLive;
  let reasoningTimer: NodeJS.Timeout | null = null;
  let reasoningSentAt = Number.NEGATIVE_INFINITY;

  const flush = () => {
    if (reasoningTimer) clearTimeout(reasoningTimer);
    reasoningTimer = null;
    coalescer.flush();
  };

  const flushReasoning = () => {
    reasoningSentAt = now();
    flush();
  };

  return {
    push(event: StreamEvent, visibility: DeltaVisibility) {
      coalescer.push(event);
      if (visibility === 'now') {
        flush();
        return;
      }
      if (visibility !== 'reasoning' || !showsReasoning || reasoningTimer) return;
      const wait = reasoningSentAt + LIVE_REASONING_GAP_MS - now();
      if (wait <= 0) flushReasoning();
      else reasoningTimer = setTimeout(flushReasoning, wait);
    },
    flush,
    setReasoningLive(live: boolean) {
      showsReasoning = live;
      if (live) flushReasoning();
    },
  };
};
