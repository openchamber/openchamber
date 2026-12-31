import { binding } from '../../native.js';
import type { StreamEvent } from './contracts.js';
import type * as Delta from '../../../contracts/lib/event-stream/delta-coalescer.js';

export const DELTA_COALESCE_WINDOW_MS = 50;
const resolveWindow = binding<(value: string | undefined, warn: (message: string) => void) => number>('core.deltaWindow');
export const resolveDeltaCoalesceWindowMs: typeof Delta.resolveDeltaCoalesceWindowMs = (env = process.env, warn = console.warn) =>
  resolveWindow(env.OPENCHAMBER_EVENT_DELTA_COALESCE_MS, warn);

type Queue = { windowMs: number; now: () => number; maxPendingChars: number; maxPendingKeys: number; last: number; chars: number; pending: Map<string, unknown> };
const enqueue = binding<(state: Queue, event: StreamEvent, separator: string) => 'pass' | 'emit' | 'flush' | 'wait'>('core.deltaPush');
const drain = binding<(state: Queue, emit: (event: StreamEvent) => void) => void>('core.deltaFlush');

export const createDeltaCoalescer: typeof Delta.createDeltaCoalescer = ({
  emit, windowMs = DELTA_COALESCE_WINDOW_MS, now = Date.now, maxPendingChars = 65536, maxPendingKeys = 64,
  setTimer = setTimeout, clearTimer = clearTimeout,
}) => {
  const state = { windowMs, now, maxPendingChars, maxPendingKeys, last: -Infinity, chars: 0, pending: new Map<string, unknown>() };
  let timer: NodeJS.Timeout | number | null = null;
  function flush() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    drain(state, emit);
  }
  function push(event: StreamEvent) {
    const action = enqueue(state, event, '\0');
    if (action === 'pass' || action === 'flush') flush();
    if (action === 'pass' || action === 'emit') return emit(event);
    if (action !== 'wait' || timer !== null) return;
    const delay = Math.max(0, state.last + windowMs - now());
    timer = setTimer(() => { timer = null; flush(); }, Number.isFinite(delay) ? delay : 0);
    if (typeof timer !== 'number') timer?.unref?.();
  }
  return { push, flush, pendingSize: () => ({ keys: state.pending.size, chars: state.chars }) };
};
