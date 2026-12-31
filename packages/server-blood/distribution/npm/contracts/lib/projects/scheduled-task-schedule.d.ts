import type { ScheduledTaskInput, ScheduledTaskSchedule } from './contracts.js';
export declare const normalizeSchedule: (value: ScheduledTaskInput['schedule'], existingSchedule: ScheduledTaskSchedule | undefined) => ScheduledTaskSchedule;
