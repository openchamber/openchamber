import { onNextFrame } from './onNextFrame';
import { onNextPaint } from './onNextPaint';

/** Runs after the next paint and always before the paint that follows it, however busy the page is. */
export const betweenPaints = (run: () => void): (() => void) => {
  const cancel = () => {
    cancelPaint();
    cancelFrame();
  };
  const runOnce = () => {
    cancel();
    run();
  };
  const cancelPaint = onNextPaint(runOnce);
  let cancelFrame = onNextFrame(() => {
    cancelFrame = onNextFrame(runOnce);
  });
  return cancel;
};
