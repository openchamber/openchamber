import { onNextFrame } from './onNextFrame';
import { onNextPaint } from './onNextPaint';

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
