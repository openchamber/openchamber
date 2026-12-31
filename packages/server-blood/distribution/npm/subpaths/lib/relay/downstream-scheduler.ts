import { binding } from '../../native.js';
import { decodeTunnelFrame } from './tunnel-codec.js';
import { MAX_PLAINTEXT_FRAME_BYTES } from './e2ee.js';

export const DOWNSTREAM_CHUNK_BYTES = 8192;
export const NEXT_FRAME_WAIT_MS = 2;
export const HEARTBEAT_WAIT_MS = 250;
type Entry<T extends ArrayBufferLike> = { frame: Uint8Array<T>; streamId: number; resolve: () => void };
type Queue<T extends ArrayBufferLike> = {
  queues: Map<number, Entry<T>[]>;
  pending: { end: number; at: number }[];
  now: () => number;
  batch: number; max: number; bytes: number; count: number; sent: number; ack: number;
  window: number; best: number; boundary: number; limited: boolean;
};
const select = binding<<T extends ArrayBufferLike>(state: Queue<T>) => Entry<T>[]>('account.downstreamSelect');
const ack = binding<<T extends ArrayBufferLike>(state: Queue<T>, bytes: number) => void>('account.downstreamAck');
const queue = binding<{
  <T extends ArrayBufferLike>(state: Queue<T>, stream: number, entry: Entry<T>): 'overflow' | 'ahead' | 'wait';
  <T extends ArrayBufferLike>(state: Queue<T>, stream: number): Entry<T>[] | undefined;
}>('account.downstreamQueue');

export function createDownstreamScheduler<T extends ArrayBufferLike = ArrayBufferLike>(
  { sendBatch, onError, maxBatchFrames = 32, now = () => performance.now() }: {
    sendBatch: (frames: Uint8Array<T>[]) => Promise<void>; onError: (cause: unknown) => void;
    maxBatchFrames?: number; now?: () => number;
  },
) {
  const state: Queue<T> = {
    queues: new Map(), pending: [], now, batch: maxBatchFrames, max: MAX_PLAINTEXT_FRAME_BYTES,
    bytes: 0, count: 0, sent: 0, ack: 0, window: 65536, boundary: 65536, best: Infinity, limited: false,
  };
  let closed = false;
  let queued = false;
  let sending: Entry<T>[] | undefined;
  let timer: NodeJS.Timeout | undefined;
  let deadline = 0;
  function stopTimer() {
    clearTimeout(timer);
    timer = undefined;
  }
  function close() {
    closed = true;
    stopTimer();
    for (const entries of state.queues.values()) for (const entry of entries) entry.resolve();
    sending?.forEach(entry => entry.resolve());
    state.queues.clear();
    state.pending.length = 0;
    state.bytes = state.count = 0;
  }
  async function drain() {
    if (closed || sending) return;
    stopTimer();
    try {
      while (!closed) {
        const batch = select(state);
        if (!batch.length) return;
        sending = batch;
        try { await sendBatch(batch.map(entry => entry.frame)); }
        finally {
          for (const entry of batch) entry.resolve();
          sending = undefined;
        }
      }
    } catch (error) { close(); onError(error); }
  }
  function schedule(ms: number) {
    if (ms > 0) {
      const target = now() + ms;
      if (timer && deadline <= target) return;
      stopTimer();
      deadline = target;
      timer = setTimeout(() => { timer = undefined; void drain(); }, ms);
    } else if (!queued) {
      queued = true;
      setImmediate(() => { queued = false; void drain(); });
    }
  }
  return {
    send(frame: Uint8Array<T>, waitMs = 0) {
      if (closed) return Promise.resolve();
      const { streamId } = decodeTunnelFrame(frame);
      const { promise, resolve } = Promise.withResolvers<void>();
      const mode = queue(state, streamId, { frame, streamId, resolve });
      if (mode === 'overflow') {
        close();
        onError(new Error('relay downstream queue limit exceeded'));
        return Promise.resolve();
      }
      schedule(waitMs);
      return mode === 'ahead' && waitMs > 0 ? Promise.resolve() : promise;
    },
    acknowledge(bytes: number) {
      if (closed) return;
      ack(state, bytes);
      void drain();
    },
    cancel(id: number) {
      for (const entry of sending ?? []) if (entry.streamId === id) entry.resolve();
      const entries = queue(state, id);
      if (!entries) return;
      for (const entry of entries) entry.resolve();
      void drain();
    },
    close,
  };
}
