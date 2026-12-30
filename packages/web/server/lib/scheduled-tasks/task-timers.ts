import type { ScheduledTask } from '../projects/contracts.js';
import { computeNextRunAt, sameSchedule } from './next-run.js';

const JITTER_MAX_MS = 2_000;
const WALL_CLOCK_CHECK_MS = 60_000;

export const buildTaskKey = (projectID: string, taskID: string) => `${projectID}:${taskID}`;

export const createTaskTimers = (
  started: () => boolean,
  taskOf: (projectID: string, taskID: string) => ScheduledTask | undefined,
  fire: (projectID: string, taskID: string, due: number, task: ScheduledTask) => void,
) => {
  const timers = new Map<string, {
    handle: ReturnType<typeof setTimeout>;
    occurrence?: { task: ScheduledTask; due: number };
  }>();

  const clearTimerForKey = (key: string) => {
    const timer = timers.get(key);
    if (!timer) return;
    clearTimeout(timer.handle);
    timers.delete(key);
  };

  const armWait = (projectID: string, taskID: string, delayMs: number, callback: () => void) => {
    if (!started()) return;
    const key = buildTaskKey(projectID, taskID);
    clearTimerForKey(key);
    timers.set(key, { handle: setTimeout(callback, delayMs) });
  };

  const scheduleTask = (projectID: string, taskID: string, due: number | null | undefined, task = taskOf(projectID, taskID)) => {
    const key = buildTaskKey(projectID, taskID);
    clearTimerForKey(key);
    if (!started() || !task || due == null || !Number.isFinite(due) || due <= 0) return;

    const delayBase = Math.max(0, Math.round(due - Date.now()));
    const jitter = delayBase === 0 ? 0 : Math.floor(Math.random() * (JITTER_MAX_MS + 1));
    const delay = delayBase + jitter;
    const handle = setTimeout(() => {
      if (timers.get(key)?.handle !== handle) return;
      if (delay > WALL_CLOCK_CHECK_MS) {
        scheduleTask(projectID, taskID, due, task);
        return;
      }
      clearTimerForKey(key);
      if (taskOf(projectID, taskID)?.enabled) fire(projectID, taskID, due, task);
    }, Math.min(delay, WALL_CLOCK_CHECK_MS));
    timers.set(key, { handle, occurrence: { task, due } });
  };

  const rearmFromTaskOrCompute = (projectID: string, taskID: string, fallbackTask: ScheduledTask, fromMs: number) => {
    const task = taskOf(projectID, taskID) ?? fallbackTask;
    if (!task.enabled) return;
    const base = Number.isFinite(fromMs) ? fromMs : Date.now();
    const next = task.state?.nextRunAt;
    const due = next !== undefined && Number.isFinite(next) && next > base ? next : computeNextRunAt(task, base);
    if (due !== null && due > base) scheduleTask(projectID, taskID, due, task);
  };

  const isArmed = (projectID: string, task: ScheduledTask) => {
    const occurrence = timers.get(buildTaskKey(projectID, task.id))?.occurrence;
    return occurrence && occurrence.due === task.state.nextRunAt && sameSchedule(occurrence.task, task);
  };

  return {
    armWait, scheduleTask, rearmFromTaskOrCompute, isArmed, clearTimerForKey,
    has: (key: string) => timers.has(key),
    clearOccurrence: (key: string) => { if (timers.get(key)?.occurrence) clearTimerForKey(key); },
    clearAll: () => { for (const key of timers.keys()) clearTimerForKey(key); },
  };
};
