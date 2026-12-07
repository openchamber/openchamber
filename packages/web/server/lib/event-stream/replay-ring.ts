export interface RingEntry {
  eventId: string;
  serializedFrame: string;
  bytes: number;
  sequence: number;
}

export function createReplayRing<T extends RingEntry>(limit: number, byteLimit: number, evicted: (entry: T) => void) {
  const slots: (T | undefined)[] = [];
  let head = 0;
  let count = 0;
  let bytes = 0;
  return {
    push(entry: T) {
      while (count && (count >= limit || bytes + entry.bytes > byteLimit)) {
        const oldest = slots[head];
        if (!oldest) throw new Error('Replay entry missing');
        evicted(oldest);
        bytes -= oldest.bytes;
        slots[head] = undefined;
        head = (head + 1) % limit;
        count--;
      }
      if (!limit || entry.bytes > byteLimit) { evicted(entry); return; }
      slots[(head + count) % limit] = entry;
      bytes += entry.bytes;
      count++;
    },
    entries() {
      const result: T[] = [];
      for (let i = 0; i < count; i++) {
        const entry = slots[(head + i) % limit];
        if (entry) result.push(entry);
      }
      return result;
    },
    clear() {
      slots.length = 0;
      head = count = bytes = 0;
    },
  };
}
