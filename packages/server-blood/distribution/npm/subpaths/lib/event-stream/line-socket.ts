import type { StreamSocket } from './contracts.js';

export const LINES_QUERY_PARAM = 'lines';

export function createLineSocket(source: StreamSocket): StreamSocket {
  const frames: string[] = [];
  let pending = 0;
  let scheduled = false;
  function flush() {
    if (!frames.length) return;
    const packet = frames.join('\n');
    frames.length = pending = 0;
    try {
      if (source.readyState === 1) source.send(packet);
    } catch {
      source.close(1011, 'Message stream send failed');
    }
  }
  return {
    get readyState() { return source.readyState; },
    get bufferedAmount() { return pending + (source.bufferedAmount ?? 0); },
    on: source.on.bind(source),
    send(frame) {
      frames.push(frame);
      pending += frame.length;
      if (pending >= 262144) return flush();
      if (scheduled) return;
      scheduled = true;
      setImmediate(() => {
        scheduled = false;
        flush();
      });
    },
    close(code, reason) {
      flush();
      source.close(code, reason);
    },
  };
}
