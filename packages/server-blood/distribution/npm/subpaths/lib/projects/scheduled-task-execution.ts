import { binding } from '../../native.js';
import { MAX_TASK_CHECK_LENGTH, MAX_TASK_PROMPT_LENGTH } from './task-text-limits.js';
import type { normalizeExecution as Normalize } from '../../../contracts/lib/projects/scheduled-task-execution.js';

const normalize = binding<(...args: [...Parameters<typeof Normalize>, number, number]) =>
  ReturnType<typeof Normalize>>('spaces.scheduleExecution');
export const normalizeExecution: typeof Normalize = (input, target) =>
  normalize(input, target, MAX_TASK_PROMPT_LENGTH, MAX_TASK_CHECK_LENGTH);
