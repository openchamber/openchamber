import { binding } from '../../native.js';

export const MAX_TASK_NAME_LENGTH = 80;
export const MAX_TASK_PROMPT_LENGTH = 20_000;
export const MAX_TASK_CHECK_LENGTH = 4_000;
export const assertTaskTextWithinLimits = binding<<T>(task: T) => T>('spaces.taskLimits');
