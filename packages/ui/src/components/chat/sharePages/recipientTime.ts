import React from 'react';

import { getCurrentIntlLocale } from '@/lib/i18n';

export const formatMoment = (at: number, now: number) => {
  const locale = getCurrentIntlLocale();
  const date = new Date(at);
  const sameDay = date.toDateString() === new Date(now).toDateString();
  const time = new Intl.DateTimeFormat(locale, sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  return { time, sameDay };
};

export const formatTimeLeft = (expiresAt: number, now: number): string | null => {
  const left = expiresAt - now;
  if (left <= 0) return null;
  const format = new Intl.RelativeTimeFormat(getCurrentIntlLocale(), { numeric: 'always' });
  const hours = Math.floor(left / 3_600_000);
  if (hours >= 24) return format.format(Math.round(left / 86_400_000), 'day');
  if (hours >= 1) return format.format(hours, 'hour');
  return format.format(Math.max(1, Math.floor(left / 60_000)), 'minute');
};

let minute = Date.now();
const minuteListeners = new Set<() => void>();
let minuteTimer: number | null = null;

const subscribeMinute = (listener: () => void) => {
  minuteListeners.add(listener);
  if (minuteTimer === null) {
    minute = Date.now();
    minuteTimer = window.setInterval(() => {
      minute = Date.now();
      for (const each of minuteListeners) each();
    }, 60_000);
  }
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteTimer !== null) {
      window.clearInterval(minuteTimer);
      minuteTimer = null;
    }
  };
};

export function useMinuteClock(): number {
  return React.useSyncExternalStore(subscribeMinute, () => minute, () => minute);
}
