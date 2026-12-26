import { jest } from 'bun:test';

/** Lets pending promises, events and I/O callbacks run without moving the paused clock. */
const eventLoopTurn = (): Promise<void> => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

const IDLE_TURNS = 3;

/**
 * Pauses the clock and jumps to the next timer whenever nothing else is left to
 * run, so a debounce or a timeout takes no real time. Timers still fire in the
 * order of their delays. Returns the function that restores the real clock.
 */
export const startIdleClock = (): (() => void) => {
  let running = true;
  jest.useFakeTimers();
  void (async () => {
    while (running) {
      for (let turn = 0; turn < IDLE_TURNS && running; turn += 1) await eventLoopTurn();
      if (running) jest.advanceTimersToNextTimer();
    }
  })();
  return () => {
    running = false;
    jest.useRealTimers();
  };
};

/** Wraps one test body in the idle clock, for files whose other cases need the real one. */
export const onIdleClock = (body: () => Promise<void>) => async (): Promise<void> => {
  const restoreClock = startIdleClock();
  try {
    await body();
  } finally {
    restoreClock();
  }
};
