import { flushSync } from 'react-dom';
import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

const waiting = new Map<() => void, number>();
let scheduled = false;
let running = false;
let lastStep = -1;

const schedule = (): void => {
  if (scheduled) return;
  scheduled = true;
  if (document.hidden) runNextTask(flush);
  else onNextFrame(() => { runNextTask(flush); });
};

function flush(): void {
  scheduled = false;
  const steps = [...waiting.values()];
  const later = steps.filter((step) => step > lastStep);
  const next = Math.min(...(later.length > 0 ? later : steps));
  lastStep = next;
  const runs = [...waiting].flatMap(([run, step]) => step === next ? [run] : []);
  for (const run of runs) waiting.delete(run);
  if (waiting.size > 0) schedule();
  // Drawn here, so the next server batch does not add its own work to the same render.
  running = true;
  try {
    flushSync(() => { for (const run of runs) run(); });
  } finally {
    running = false;
    if (waiting.size === 0) lastStep = -1;
  }
}

/**
 * Runs once the next frame is painted, together with everything else waiting
 * at the same `step`, so the updates they make render once. One step runs per
 * frame, in order, and only after the last one does the first take its turn
 * again: work that began finishes before newer work starts. A hidden page
 * paints nothing and runs it in the next task.
 */
export const afterPaint = (run: () => void, step = 0): (() => void) => {
  waiting.set(run, step);
  schedule();
  return () => { waiting.delete(run); };
};

/** Whether what renders now was brought by a step rather than by a new change. */
export const isRunningAfterPaint = (): boolean => running;
