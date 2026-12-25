import { afterDelay } from './afterDelay';
import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

const PAINT_WAIT_LIMIT_MS = 100;

export const onNextPaint = (run: () => void): (() => void) => {
  if (document.hidden) return runNextTask(run);
  let cancelPaint = onNextFrame(() => {
    cancelPaint = runNextTask(() => {
      stopWaiting();
      run();
    });
  });
  const stopWaiting = afterDelay(PAINT_WAIT_LIMIT_MS, () => {
    cancelPaint();
    run();
  });
  return () => {
    cancelPaint();
    stopWaiting();
  };
};
