import { flushSync } from 'react-dom';
import { onNextFrame } from './onNextFrame';
import { runNextTask } from './runNextTask';

const waiting = new Map<() => void, number>();
let scheduled = false;

const schedule = (): void => {
  if (scheduled) return;
  scheduled = true;
  if (document.hidden) runNextTask(flush);
  else onNextFrame(() => { runNextTask(flush); });
};

function flush(): void {
  scheduled = false;
  const latest = Math.max(...waiting.values());
  const runs = [...waiting].flatMap(([run, step]) => step === latest ? [run] : []);
  for (const run of runs) waiting.delete(run);
  if (waiting.size > 0) schedule();
  // Drawn here, so the next server batch does not add its own work to the same render.
  flushSync(() => { for (const run of runs) run(); });
}

/**
 * Runs once the next frame is painted, together with everything else waiting
 * at the same `step`, so the updates they make render once. One step runs per
 * frame and the furthest goes first: work that already began finishes before
 * newer work starts, and two steps never share a frame. A hidden page paints
 * nothing and runs it in the next task.
 */
export const afterPaint = (run: () => void, step = 0): (() => void) => {
  waiting.set(run, step);
  schedule();
  return () => { waiting.delete(run); };
};
