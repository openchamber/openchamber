import type { ScheduledTaskExecution, ScheduledTaskInput } from './contracts.js';
export declare const normalizeExecution: (value: ScheduledTaskInput['execution'], targetSessionId: string | null) => ScheduledTaskExecution;
