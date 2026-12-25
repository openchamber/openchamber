import { runNextTask } from '@/lib/timing/runNextTask';

let applying = false;

/** Marks the store updates of this task as brought by the server, not by the user's own action. */
export const noteServerEvents = (): void => {
  if (applying) return;
  applying = true;
  runNextTask(() => { applying = false; });
};

export const isApplyingServerEvents = (): boolean => applying;
