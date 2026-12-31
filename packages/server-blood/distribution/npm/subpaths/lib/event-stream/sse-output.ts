import { DELTA_HOLD_HEADER, DELTA_HOLD_VISIBLE } from './delta-hold.js';
import { createHeldSse } from './held-sse.js';
import type * as Output from '../../../contracts/lib/event-stream/sse-output.js';

export const takeDeltaHold: typeof Output.takeDeltaHold = headers => {
  const hold = headers[DELTA_HOLD_HEADER] === DELTA_HOLD_VISIBLE;
  delete headers[DELTA_HOLD_HEADER];
  return hold;
};

export const createSseBoundaryTracker: typeof Output.createSseBoundaryTracker = () => {
  let tail = '';
  const decoder = new TextDecoder();
  return {
    observe(chunk) {
      const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
      tail = (tail + text.replace(/\r\n?/g, '\n')).slice(-2);
      return this.isAtBoundary();
    },
    isAtBoundary: () => !tail || tail === '\n\n',
  };
};

export const createSseOutput: typeof Output.createSseOutput = (write, holdsDeltas) => {
  const boundary = createSseBoundaryTracker();
  let last = Promise.resolve(true);
  const held = holdsDeltas ? createHeldSse(text => { last = write(text); }) : null;
  return {
    isAtBoundary: boundary.isAtBoundary,
    push(value) {
      if (held) {
        held.push(value);
        return last;
      }
      boundary.observe(value);
      return write(value);
    },
    pushBlock(block) {
      if (!held) return write(block);
      held.push(block);
      return last;
    },
    end() {
      held?.end();
      return last;
    },
  };
};
