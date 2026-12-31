import { CronExpressionParser } from 'cron-parser';
import { binding } from '../../native.js';
import { DateTime } from '../shared/luxon.js';
import type * as Schedule from '../../../contracts/lib/scheduled-tasks/next-run.js';
export type { ScheduleInput } from '../../../contracts/lib/scheduled-tasks/next-run.js';

export const TASK_DUE_SLACK_MS = 5000;
function cron(expression: string, tz: string, time: number) {
  try {
    return CronExpressionParser.parse(expression, { tz, currentDate: new Date(time) }).next().getTime();
  } catch {
    return null;
  }
}
const compute = binding<(task: unknown, now: number, dates: typeof DateTime, parser: typeof cron) => number | null>('tasks.next');
const due = binding<(task: unknown, now: number, future: boolean, resolve: typeof Schedule.computeNextRunAt) => number | null>('tasks.due');
export const sameSchedule = binding<typeof Schedule.sameSchedule>('tasks.same');
export const computeNextRunAt: typeof Schedule.computeNextRunAt = (task, now = Date.now()) => compute(task, now, DateTime, cron);
export const unstartedRunAt: typeof Schedule.unstartedRunAt = (task, now = Date.now()) => due(task, now, false, computeNextRunAt);
export const imminentFutureRunAt: typeof Schedule.imminentFutureRunAt = (task, now = Date.now()) => due(task, now, true, computeNextRunAt);
