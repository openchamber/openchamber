import type { ScheduledTask } from '../projects/contracts.js';
export declare const buildTaskKey: (projectID: string, taskID: string) => string;
export declare const createTaskTimers: (started: () => boolean, taskOf: (projectID: string, taskID: string) => ScheduledTask | undefined, fire: (projectID: string, taskID: string, due: number, task: ScheduledTask) => void) => {
    armWait: (projectID: string, taskID: string, delayMs: number, callback: () => void) => void;
    scheduleTask: (projectID: string, taskID: string, due: number | null | undefined, task?: ScheduledTask | undefined) => void;
    rearmFromTaskOrCompute: (projectID: string, taskID: string, fallbackTask: ScheduledTask, fromMs: number) => void;
    isArmed: (projectID: string, task: ScheduledTask) => boolean | undefined;
    clearTimerForKey: (key: string) => void;
    has: (key: string) => boolean;
    clearOccurrence: (key: string) => void;
    clearAll: () => void;
};
