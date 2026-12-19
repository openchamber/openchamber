import { CronExpressionParser } from 'cron-parser';
import { DateTime, IANAZone } from '../shared/luxon.js';
import { asNonEmptyString } from '../shared/object-guards.js';
import type { ScheduledTaskInput, ScheduledTaskSchedule } from './contracts.js';
import { clampLength } from './scheduled-task-state.js';

const MAX_CRON_LENGTH = 200;

type TaskScheduleSource = { times?: unknown; time?: unknown; timezone?: unknown };

const hasScheduleFields = (value: unknown): value is TaskScheduleSource & { kind?: unknown; weekdays?: unknown; date?: unknown; cron?: unknown } =>
  Boolean(value) && typeof value === 'object';
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isInputArray = (value: unknown): value is unknown[] => Array.isArray(value);

const normalizeTimeValue = (time: string | null) => {
  if (!time) {
    return null;
  }
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
    return null;
  }
  return time;
};

const normalizeDateValue = (date: string | null) => {
  if (!date) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  const parsed = DateTime.fromISO(date, { zone: 'UTC' });
  if (!parsed.isValid || parsed.toFormat('yyyy-LL-dd') !== date) {
    return null;
  }
  return date;
};

const normalizeWeekdays = (value: unknown[]) => {
  const unique = new Set<number>();
  for (const entry of value) {
    if (!isInteger(entry)) {
      return null;
    }
    if (entry < 0 || entry > 6) {
      return null;
    }
    unique.add(entry);
  }

  if (unique.size === 0) {
    return null;
  }

  return Array.from(unique).sort((a, b) => a - b);
};

const resolveScheduleTimes = (value: TaskScheduleSource, existingSchedule: TaskScheduleSource | undefined) => {
  const times = [];

  if (isInputArray(value?.times)) {
    for (const item of value.times) {
      const normalized = normalizeTimeValue(asNonEmptyString(item));
      if (!normalized) {
        throw new Error('schedule.times is invalid: every entry must be HH:mm');
      }
      times.push(normalized);
    }
  }

  const legacySingleTime = normalizeTimeValue(asNonEmptyString(value?.time));
  if (legacySingleTime) {
    times.push(legacySingleTime);
  }

  if (times.length === 0 && isInputArray(existingSchedule?.times)) {
    for (const item of existingSchedule.times) {
      const normalized = normalizeTimeValue(asNonEmptyString(item));
      if (normalized) {
        times.push(normalized);
      }
    }
  }

  const uniqueSorted = Array.from(new Set(times)).sort((a, b) => a.localeCompare(b));
  if (uniqueSorted.length === 0) {
    return null;
  }
  return uniqueSorted;
};

const resolveDefaultTimezone = () => {
  const resolved = DateTime.local().zoneName;
  if (resolved && IANAZone.isValidZone(resolved)) {
    return resolved;
  }
  return 'UTC';
};

const normalizeTimezone = (timezone: string | null, fallback: string) => {
  if (!timezone) {
    return fallback;
  }
  return IANAZone.isValidZone(timezone) ? timezone : null;
};

const validateCronExpression = (expression: string, timezone: string) => {
  try {
    const iterator = CronExpressionParser.parse(expression, {
      tz: timezone,
      currentDate: new Date(),
    });
    iterator.next();
    return true;
  } catch {
    return false;
  }
};

export const normalizeSchedule = (value: ScheduledTaskInput['schedule'], existingSchedule: ScheduledTaskSchedule | undefined): ScheduledTaskSchedule => {
  if (!hasScheduleFields(value)) {
    throw new Error('schedule is required');
  }

  const kind = asNonEmptyString(value.kind);
  if (kind !== 'daily' && kind !== 'weekly' && kind !== 'once' && kind !== 'cron') {
    throw new Error('schedule.kind is invalid: use daily, weekly, once, or cron');
  }

  const fallbackTimezone = existingSchedule?.timezone || resolveDefaultTimezone();
  const timezone = normalizeTimezone(asNonEmptyString(value.timezone), fallbackTimezone);
  if (!timezone) {
    throw new Error('schedule.timezone is invalid: use an IANA timezone name');
  }

  if (kind === 'daily') {
    const times = resolveScheduleTimes(value, existingSchedule);
    if (!times) {
      throw new Error('schedule.times is invalid: a daily schedule needs at least one HH:mm value');
    }
    return { kind, times, timezone };
  }

  if (kind === 'weekly') {
    const times = resolveScheduleTimes(value, existingSchedule);
    if (!times) {
      throw new Error('schedule.times is invalid: a weekly schedule needs at least one HH:mm value');
    }
    const weekdays = isInputArray(value.weekdays) ? normalizeWeekdays(value.weekdays) : null;
    if (!weekdays) {
      throw new Error('schedule.weekdays is invalid: a weekly schedule needs values from 0 to 6');
    }
    return { kind, times, weekdays, timezone };
  }

  if (kind === 'once') {
    const date = normalizeDateValue(asNonEmptyString(value.date));
    if (!date) {
      throw new Error('schedule.date is invalid: a once schedule needs YYYY-MM-DD');
    }

    const time = normalizeTimeValue(asNonEmptyString(value.time));
    if (!time) {
      throw new Error('schedule.time is invalid: a once schedule needs HH:mm');
    }

    return { kind, date, time, timezone };
  }

  const cron = clampLength(asNonEmptyString(value.cron) || '', MAX_CRON_LENGTH);
  if (!cron) {
    throw new Error('schedule.cron is required for cron schedule');
  }

  if (!validateCronExpression(cron, timezone)) {
    throw new Error('schedule.cron is invalid');
  }

  return { kind, cron, timezone };
};
