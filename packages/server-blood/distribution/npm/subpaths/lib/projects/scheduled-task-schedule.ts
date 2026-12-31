import { CronExpressionParser } from 'cron-parser';
import { binding } from '../../native.js';
import { DateTime, IANAZone } from '../shared/luxon.js';
import type { normalizeSchedule as Normalize } from '../../../contracts/lib/projects/scheduled-task-schedule.js';

function timezone(requested?: string, fallback?: string) {
  if (requested) return IANAZone.isValidZone(requested) ? requested : null;
  if (fallback) return fallback;
  const local = DateTime.local().zoneName;
  return local && IANAZone.isValidZone(local) ? local : 'UTC';
}
function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = DateTime.fromISO(date, { zone: 'UTC' });
  return parsed.isValid && parsed.toFormat('yyyy-LL-dd') === date;
}
function validCron(cron: string, tz: string) {
  try {
    CronExpressionParser.parse(cron, { tz, currentDate: new Date() }).next();
    return true;
  } catch { return false; }
}
const normalize = binding<(...args: [...Parameters<typeof Normalize>, typeof timezone, typeof validDate, typeof validCron]) =>
  ReturnType<typeof Normalize>>('spaces.calendar');
export const normalizeSchedule: typeof Normalize = (input, existing) =>
  normalize(input, existing, timezone, validDate, validCron);
