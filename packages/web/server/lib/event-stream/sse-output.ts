import type { OutgoingHttpHeaders } from 'node:http';

import { DELTA_HOLD_HEADER, DELTA_HOLD_VISIBLE } from './delta-hold.js';
import { isString } from './guards.js';
import { createHeldSse } from './held-sse.js';

export const createSseBoundaryTracker = () => {
  const decoder = new TextDecoder();
  let tail = '';

  const normalize = (value: string) => value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  return {
    observe(value: string | Uint8Array) {
      const text = isString(value)
        ? value
        : decoder.decode(value, { stream: true });
      if (text.length > 0) {
        tail = `${tail}${normalize(text)}`;
        if (tail.length > 4096) {
          tail = tail.slice(-4096);
        }
      }
      return this.isAtBoundary();
    },
    isAtBoundary() {
      return tail.length === 0 || tail.endsWith('\n\n');
    },
  };
};

export const takeDeltaHold = (headers: OutgoingHttpHeaders) => {
  const holds = headers[DELTA_HOLD_HEADER] === DELTA_HOLD_VISIBLE;
  delete headers[DELTA_HOLD_HEADER];
  return holds;
};

export const createSseOutput = (write: (value: string | Uint8Array) => Promise<boolean>, holdsDeltas: boolean) => {
  const boundary = createSseBoundaryTracker();
  let written = Promise.resolve(true);
  const held = holdsDeltas ? createHeldSse((text) => { written = write(text); }) : null;
  return {
    isAtBoundary: () => boundary.isAtBoundary(),
    push(value: Uint8Array) {
      if (!held) {
        boundary.observe(value);
        return write(value);
      }
      held.push(value);
      return written;
    },
    pushBlock(block: string) {
      if (!held) return write(block);
      held.push(block);
      return written;
    },
    end() {
      held?.end();
      return written;
    },
  };
};
