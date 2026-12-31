import type { ScheduledTaskInput } from './contracts.js';
export declare const MAX_TASK_NAME_LENGTH = 80;
export declare const MAX_TASK_PROMPT_LENGTH = 20000;
export declare const MAX_TASK_CHECK_LENGTH = 4000;
export declare const assertTaskTextWithinLimits: (task: ScheduledTaskInput) => ScheduledTaskInput;
