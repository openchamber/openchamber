import type { StreamSocket } from './contracts.js';

export const LINES_QUERY_PARAM = 'lines';
const MAX_MESSAGE_CHARS = 256 * 1024;

export const createLineSocket = (socket: StreamSocket): StreamSocket => {
  let lines: string[] = [];
  let pendingChars = 0;
  let queued = false;

  const flush = () => {
    if (lines.length === 0) return;
    const text = lines.join('\n');
    lines = [];
    pendingChars = 0;
    try {
      if (socket.readyState === 1) socket.send(text);
    } catch {
      socket.close(1011, 'Message stream send failed');
    }
  };

  return {
    get readyState() {
      return socket.readyState;
    },
    get bufferedAmount() {
      return (socket.bufferedAmount ?? 0) + pendingChars;
    },
    send(frame) {
      lines.push(frame);
      pendingChars += frame.length;
      if (pendingChars >= MAX_MESSAGE_CHARS) {
        flush();
        return;
      }
      if (queued) return;
      queued = true;
      setImmediate(() => {
        queued = false;
        flush();
      });
    },
    close(code, reason) {
      flush();
      socket.close(code, reason);
    },
    on: socket.on.bind(socket),
  };
};
