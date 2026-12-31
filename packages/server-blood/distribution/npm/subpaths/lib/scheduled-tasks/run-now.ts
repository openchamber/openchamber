import { binding } from '../../native.js';
import { buildTaskKey } from './task-timers.js';
import type { createRunNow as Create } from '../../../contracts/lib/scheduled-tasks/run-now.js';

const run = binding<(...args: unknown[]) => ReturnType<ReturnType<typeof Create>>>('tasks.runNow');
export const createRunNow: typeof Create = ({ runningTaskKeys, queuedTaskKeys, runTask }) =>
  (project, id, mayStart, restore = false) => run(buildTaskKey(project, id), runningTaskKeys, queuedTaskKeys, runTask, project, id, mayStart, restore);
