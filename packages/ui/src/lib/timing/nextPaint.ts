import { afterDelay } from './afterDelay';
import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

const PAINT_WAIT_LIMIT_MS = 100;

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
