import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { formatDateTimeForPreference, formatTimeForPreference } from '@/lib/timeFormat';
import { formatCompactNumber } from '@/lib/numberFormat';
import type { TimeFormatPreference } from '@/stores/useUIStore';
import { getCurrentIntlLocale, type I18nKey, type I18nParams } from '@/lib/i18n';
import type { UsageWindow, UsageWindowValue } from '@/types/quota';

const t = (key: Parameters<typeof formatMessage>[1], params?: Parameters<typeof formatMessage>[2]) => formatMessage(useI18nStore.getState().dictionary, key, params);

export const clampPercent = (value: number | null): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
};

export const formatPercent = (value: number | null): string => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '-';
  }
  return `${Math.round(value)}%`;
};

const formatCredits = (value: number): string => (
  (Math.round(value * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })
);

type QuotaDisplayMode = 'usage' | 'remaining';

export const formatQuotaValueLabel = (
  window: Pick<UsageWindow, 'valueLabel' | 'creditsUsed' | 'credits'>,
  percent: number | null,
  translate: (key: I18nKey, params?: I18nParams) => string,
  mode: QuotaDisplayMode = 'usage',
): string => {
  if (window.creditsUsed !== undefined) {
    return translate('quota.value.creditsUsed', { credits: formatCredits(window.creditsUsed) });
  }
  if (window.credits) {
    const { used, limit, remaining = Math.max(0, Math.round((limit - used) * 1e6) / 1e6) } = window.credits;
    const shown = mode === 'remaining' ? remaining : used;
    return `${formatCredits(shown)} / ${formatCredits(limit)}`;
  }
  return window.valueLabel ?? formatPercent(percent);
};

const formatStructuredQuotaValue = (
  value: UsageWindowValue,
  translate: (key: I18nKey, params?: I18nParams) => string,
): string => {
  if (value.kind === 'requests') {
    return translate('quota.value.requests', { count: new Intl.NumberFormat(getCurrentIntlLocale()).format(value.count) });
  }
  const money = new Intl.NumberFormat(getCurrentIntlLocale(), { style: 'currency', currency: 'USD' });
  if (value.spent === null) {
    const unknown = translate('quota.value.unknown');
    return value.limit === null
      ? unknown
      : translate('settings.usage.consoleBudgets.spentOf', { spent: unknown, limit: money.format(value.limit) });
  }
  const spent = money.format(value.spent);
  return value.limit === null
    ? translate('quota.value.spent', { spent })
    : translate('settings.usage.consoleBudgets.spentOf', { spent, limit: money.format(value.limit) });
};

export const formatQuotaWindowValueLabel = (
  window: UsageWindow,
  percent: number | null,
  translate: (key: I18nKey, params?: I18nParams) => string,
  mode: QuotaDisplayMode = 'usage',
): string => {
  const value = window.value;
  if (!value) return formatQuotaValueLabel(window, percent, translate, mode);
  return formatStructuredQuotaValue(value, translate);
};

export const formatQuotaRowValue = (
  window: Pick<UsageWindow, 'value' | 'valueLabel'>,
  percent: number | null,
  translate: (key: I18nKey, params?: I18nParams) => string,
): string => {
  if (percent !== null) return `${Math.round(percent)}%`;
  if (window.value) return formatStructuredQuotaValue(window.value, translate);
  return window.valueLabel ?? '';
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const roundToMinute = (timestamp: number): number => Math.round(timestamp / MINUTE_MS) * MINUTE_MS;

const getQuotaResetDate = (resetAt: number, providerId: string | undefined, now: Date): Date => {
  const date = new Date(resetAt);
  if (providerId === 'claude' && Number.isFinite(date.getTime()) && resetAt > now.getTime()) {
    date.setTime(roundToMinute(resetAt));
  }
  return date;
};

export const formatQuotaResetLabel = (
  resetAt: number | null,
  fallback?: string | null,
  timeFormatPreference: TimeFormatPreference = 'auto',
  providerId?: string,
): string => {
  if (!resetAt) {
    return fallback ?? '';
  }

  try {
    const now = new Date();
    const resetDate = getQuotaResetDate(resetAt, providerId, now);
    if (!Number.isFinite(resetDate.getTime())) {
      return fallback ?? '';
    }

    const isToday = resetDate.toDateString() === now.toDateString();

    if (isToday) {
      return formatTimeForPreference(resetDate, timeFormatPreference, { fallback: fallback ?? '' });
    }

    return formatDateTimeForPreference(resetDate, timeFormatPreference, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return fallback ?? '';
  }
};

export const formatQuotaResetShort = (
  resetAt: number | null,
  fallback?: string | null,
  timeFormatPreference: TimeFormatPreference = 'auto',
  { providerId, now = new Date() }: { providerId?: string; now?: Date } = {},
): string => {
  if (!resetAt) return fallback ?? '';
  const resetDate = getQuotaResetDate(resetAt, providerId, now);
  if (!Number.isFinite(resetDate.getTime())) return fallback ?? '';
  if (resetDate.toDateString() === now.toDateString()) {
    return formatTimeForPreference(resetDate, timeFormatPreference, { fallback: fallback ?? '' });
  }
  const displayTime = resetDate.getTime();
  const cutoff = now.getTime() + WEEK_MS;
  const withinWeek = providerId === 'claude' ? displayTime <= roundToMinute(cutoff) : displayTime < cutoff;
  if (displayTime > now.getTime() && withinWeek) {
    return formatDateTimeForPreference(resetDate, timeFormatPreference, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  }
  return formatDateTimeForPreference(resetDate, timeFormatPreference, { month: 'short', day: 'numeric' });
};

export const formatQuotaResetDuration = (
  resetAt: number | null,
  { now = Date.now() }: { now?: Date | number } = {},
): string | null => {
  if (!resetAt || !Number.isFinite(resetAt)) return null;
  const remaining = resetAt - (now instanceof Date ? now.getTime() : now);
  if (remaining <= 0) return null;
  if (remaining < MINUTE_MS) {
    return t('quota.reset.lessThanMinute');
  }
  if (remaining < HOUR_MS) {
    return t('common.relative.minutesAgoCompact', { count: Math.floor(remaining / MINUTE_MS) });
  }
  if (remaining < DAY_MS) {
    const hours = Math.floor(remaining / HOUR_MS);
    const minutes = Math.floor((remaining - hours * HOUR_MS) / MINUTE_MS);
    return minutes === 0
      ? t('common.relative.hoursAgoCompact', { count: hours })
      : t('common.duration.hoursMinutesCompact', { hours, minutes });
  }
  const days = Math.floor(remaining / DAY_MS);
  if (remaining < WEEK_MS) {
    const hours = Math.floor((remaining - days * DAY_MS) / HOUR_MS);
    return hours === 0
      ? t('common.relative.daysAgoCompact', { count: days })
      : t('common.duration.daysHoursCompact', { days, hours });
  }
  return t('common.relative.daysAgoCompact', { count: days });
};

export const formatQuotaResetRelative = (
  resetAt: number | null,
  options: { now?: Date | number } = {},
): string | null => {
  const duration = formatQuotaResetDuration(resetAt, options);
  return duration === null ? null : t('quota.reset.inDuration', { duration });
};

export const compactQuotaValueLabel = (label: string): string => (
  label.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?/g, (match) => {
    const value = Number(match.replace(/,/g, ''));
    return Number.isFinite(value) && value >= 1_000 ? formatCompactNumber(value) : match;
  })
);

export const resolveUsageTone = (percent: number | null): 'safe' | 'warn' | 'critical' => {
  if (percent === null) {
    return 'safe';
  }
  if (percent >= 80) {
    return 'critical';
  }
  if (percent >= 50) {
    return 'warn';
  }
  return 'safe';
};

export const formatWindowLabel = (label: string): string => {
  if (label === '5h') return t('quota.window.5h');
  if (label === '7d') return t('quota.window.weekly');
  if (label === 'extra_usage') return t('quota.window.extraUsage');
  if (label === 'weekly') return t('quota.window.weekly');
  if (label === 'daily') return t('quota.window.daily');
  if (label === 'monthly') return t('quota.window.monthly');
  if (label === 'monthly_total') return t('quota.window.monthlyTotal');
  if (label === 'monthly_byok') return t('quota.window.monthlyByok');
  if (label === 'credits') return t('quota.window.credits');
  if (label === 'usage') return t('chat.workStatus.section.usage');
  if (label === 'key_limit') return t('quota.window.keyLimit');
  if (label === 'credits_balance') return t('quota.window.creditsBalance');
  if (label === 'monthly_credits') return t('quota.window.monthlyCredits');
  if (label === 'purchased_credits') return t('quota.window.purchasedCredits');
  if (label === 'free_credits') return t('quota.window.freeCredits');
  if (label === 'billing_cycle') return t('quota.window.billingCycle');
  if (label === 'plan_limit') return t('quota.window.planLimit');
  if (label === 'auto') return t('quota.window.auto');
  if (label === 'api') return t('quota.window.api');
  if (label === 'vibe') return 'Vibe';
  if (label === 'on_demand') return t('quota.window.onDemand');
  if (label === 'session') return t('quota.window.session');
  if (label === 'premium') return t('quota.window.premium');
  if (label === 'chat') return t('quota.window.chat');
  if (label === 'completions') return t('quota.window.completions');
  if (label === 'premium_interactions') return t('quota.window.premiumInteractions');
  return label;
};
