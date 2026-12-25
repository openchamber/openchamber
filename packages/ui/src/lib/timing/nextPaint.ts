import { afterDelay } from './afterDelay';
import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

/** A covered or hidden window stops painting without saying so. */
const PAINT_WAIT_LIMIT_MS = 100;

/** Resolves once what is already changed is on the screen, so work after it gets a frame of its own. */
export const nextPaint = (): Promise<void> => new Promise((resolve) => {
  if (document.hidden) {
    resolve();
    return;
  }
  const stopWaiting = afterDelay(PAINT_WAIT_LIMIT_MS, resolve);
  onNextFrame(() => {
    runNextTask(() => {
      stopWaiting();
      resolve();
    });
  });
});
