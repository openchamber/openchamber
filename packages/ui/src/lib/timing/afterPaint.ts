import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

const waiting = new Set<() => void>();
let scheduled = false;

const flush = (): void => {
  scheduled = false;
  const runs = [...waiting];
  waiting.clear();
  for (const run of runs) run();
};

/**
 * Runs once the next frame is painted, together with everything else waiting
 * for it, so the updates they make render once. A hidden page paints nothing
 * and runs it in the next task.
 */
export const afterPaint = (run: () => void): (() => void) => {
  waiting.add(run);
  if (!scheduled) {
    scheduled = true;
    if (document.hidden) runNextTask(flush);
    else onNextFrame(() => { runNextTask(flush); });
  }
  return () => { waiting.delete(run); };
};
