import type { ScheduledTask } from '../projects/contracts.js';
export declare const TASK_DUE_SLACK_MS = 5000;
export type ScheduleInput = {
    timezone?: string;
} & ({
    kind: 'daily';
    times?: string[];
    time?: string;
} | {
    kind: 'weekly';
    times?: string[];
    time?: string;
    weekdays?: number[];
} | {
    kind: 'once';
    date: string;
    time: string;
} | {
    kind: 'cron';
    cron: string;
});
export declare const computeNextRunAt: (task: {
    enabled: boolean;
    schedule?: ScheduleInput;
} | null | undefined, nowMs?: number) => any;
export declare const sameSchedule: (a: ScheduledTask, b: ScheduledTask) => boolean;
export declare const unstartedRunAt: (task: ScheduledTask, nowMs?: number) => any;
export declare const imminentFutureRunAt: (task: ScheduledTask, nowMs?: number) => any;
