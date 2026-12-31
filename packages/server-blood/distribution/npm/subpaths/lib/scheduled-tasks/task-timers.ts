import { binding } from '../../native.js';
import { computeNextRunAt, sameSchedule } from './next-run.js';
import type { createTaskTimers as Create } from '../../../contracts/lib/scheduled-tasks/task-timers.js';
import type { ScheduledTask } from '../../../contracts/lib/projects/contracts.js';

const delayFor = binding<(due: number, now: number) => number | null>('tasks.delay');
export const buildTaskKey = (project: string, id: string) => `${project}:${id}`;
type Timer = { handle: ReturnType<typeof setTimeout>; task?: ScheduledTask; due?: number };

export const createTaskTimers: typeof Create = (started, taskOf, fire) => {
  const timers = new Map<string, Timer>();
  const clearTimerForKey = (key: string) => {
    const timer = timers.get(key);
    if (timer) clearTimeout(timer.handle);
    timers.delete(key);
  };
  const scheduleTask: ReturnType<typeof Create>['scheduleTask'] = (project, id, due, task = taskOf(project, id)) => {
    const key = buildTaskKey(project, id);
    clearTimerForKey(key);
    if (!started() || !task || due == null) return;
    const delay = delayFor(due, Date.now());
    if (delay === null) return;
    const handle = setTimeout(() => {
      if (timers.get(key)?.handle !== handle) return;
      if (delay > 60000) return scheduleTask(project, id, due, task);
      clearTimerForKey(key);
      if (taskOf(project, id)?.enabled) fire(project, id, due, task);
    }, Math.min(delay, 60000));
    timers.set(key, { handle, due, task });
  };
  return {
    scheduleTask, clearTimerForKey, has: key => timers.has(key),
    clearAll() { for (const key of timers.keys()) clearTimerForKey(key); },
    clearOccurrence(key) { if (timers.get(key)?.task) clearTimerForKey(key); },
    armWait(project, id, delay, callback) {
      if (!started()) return;
      const key = buildTaskKey(project, id);
      clearTimerForKey(key);
      timers.set(key, { handle: setTimeout(callback, delay) });
    },
    isArmed(project, task) {
      const timer = timers.get(buildTaskKey(project, task.id));
      return timer?.task && timer.due === task.state.nextRunAt && sameSchedule(timer.task, task);
    },
    rearmFromTaskOrCompute(project, id, fallback, from) {
      const task = taskOf(project, id) ?? fallback;
      if (!task.enabled) return;
      const base = Number.isFinite(from) ? from : Date.now();
      const next = task.state?.nextRunAt;
      const due = next !== undefined && Number.isFinite(next) && next > base ? next : computeNextRunAt(task, base);
      if (due !== null && due > base) scheduleTask(project, id, due, task);
    },
  };
};
