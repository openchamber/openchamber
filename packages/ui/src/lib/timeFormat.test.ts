import { expect, test } from 'bun:test';
import { getCurrentIntlLocale } from './i18n';
import { formatDateTimeForPreference } from './timeFormat';

test('short timestamps follow the clock preference without changing the locale date', () => {
  const date = new Date(2026, 11, 15, 17, 26);
  const options = { dateStyle: 'short', timeStyle: 'short' } as const;
  const displayed = (hour12: boolean) => new Intl.DateTimeFormat(getCurrentIntlLocale(), { ...options, hour12 }).format(date);
  expect(formatDateTimeForPreference(date, '24h', options)).toBe(displayed(false));
  expect(formatDateTimeForPreference(date, '12h', options)).toBe(displayed(true));
});
