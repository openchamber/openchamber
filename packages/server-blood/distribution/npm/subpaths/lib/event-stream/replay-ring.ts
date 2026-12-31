import { binding } from '../../native.js';
import type { RingEntry } from '../../../contracts/lib/event-stream/replay-ring.js';

type Queue<T> = { items: T[]; bytes: number };
const push = binding<<T>(queue: Queue<T>, entry: T, count: number, bytes: number, evict: (entry: T) => void) => void>('core.ringPush');

export function createReplayRing<T extends RingEntry>(limit: number, byteLimit: number, evicted: (entry: T) => void) {
  const queue: Queue<T> = { items: [], bytes: 0 };
  return {
    push: (entry: T) => push(queue, entry, limit, byteLimit, evicted),
    entries: () => queue.items.slice(),
    clear() {
      queue.items.length = 0;
      queue.bytes = 0;
    },
  };
}
