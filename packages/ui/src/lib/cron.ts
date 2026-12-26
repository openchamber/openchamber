import { CronExpressionParser } from 'cron-parser';

import type { I18nKey } from '@/lib/i18n';

export type CronValidationResult = {
  valid: boolean;
};

export function isValidCronExpression(expression: string): CronValidationResult {
  if (!expression || !expression.trim()) {
    return { valid: false };
  }
  try {
    CronExpressionParser.parse(expression);
    return { valid: true };
  } catch {
    return { valid: false };
  }
}

export function getNextRuns(
  expression: string,
  timezone: string,
  count: number = 4,
): Date[] {
  try {
    const options = timezone ? { tz: timezone, currentDate: new Date() } : { currentDate: new Date() };
    const interval = CronExpressionParser.parse(expression, options);
    const dates: Date[] = [];
    for (let i = 0; i < count; i += 1) {
      const next = interval.next();
      if (next) {
        dates.push(next.toDate());
      }
    }
    return dates;
  } catch {
    return [];
  }
}

export const CRON_EXAMPLES: ReadonlyArray<{
  expression: string;
  labelKey: I18nKey;
}> = [
  { expression: '*/5 * * * *', labelKey: 'sessions.scheduledTasks.editor.cronExpression.examples.every5min' },
  { expression: '0 * * * *', labelKey: 'sessions.scheduledTasks.editor.cronExpression.examples.everyHour' },
  { expression: '0 9 * * 1', labelKey: 'sessions.scheduledTasks.editor.cronExpression.examples.monday9am' },
  { expression: '0 9,17 * * *', labelKey: 'sessions.scheduledTasks.editor.cronExpression.examples.9am5pm' },
  { expression: '0 0 1 * *', labelKey: 'sessions.scheduledTasks.editor.cronExpression.examples.firstOfMonth' },
];
