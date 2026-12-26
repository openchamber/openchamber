import { runNextTask } from '@/lib/timing/runNextTask';

let applying = false;

export const noteServerEvents = (): void => {
  if (applying) return;
  applying = true;
  runNextTask(() => { applying = false; });
};

export const isApplyingServerEvents = (): boolean => applying;
