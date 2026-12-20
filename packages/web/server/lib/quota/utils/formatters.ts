import type { ProviderUsage, QuotaResult, QuotaResultInput, ResetTimestamp, UsageWindow, UsageWindowInput } from './contracts.js';

export const formatResetTime = (timestamp: ResetTimestamp) => {
  try {
    const resetDate = new Date(timestamp);
    if (!Number.isFinite(resetDate.getTime())) {
      return null;
    }

    const now = new Date();
    const isToday = resetDate.toDateString() === now.toDateString();
    
    if (isToday) {
      return resetDate.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit'
      });
    }
    
    return resetDate.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return null;
  }
};

const hasResetTimestamp = (resetAt: ResetTimestamp | null | undefined): resetAt is ResetTimestamp => resetAt !== null && resetAt !== undefined && resetAt !== '';

export const calculateResetAfterSeconds = (resetAt: ResetTimestamp | null | undefined) => {
  if (!hasResetTimestamp(resetAt)) return null;
  const resetAtTime = new Date(resetAt).getTime();
  if (!Number.isFinite(resetAtTime)) return null;
  const delta = Math.floor((resetAtTime - Date.now()) / 1000);
  return delta < 0 ? 0 : delta;
};

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

export const toUsageWindow = <Input extends UsageWindowInput<unknown, unknown, ResetTimestamp | null | undefined>>(input: Input): UsageWindow<Input['usedPercent'], NonNullable<Input['windowSeconds']> | null, Input['resetAt']> => {
  const { usedPercent, windowSeconds, resetAt, valueLabel, value, creditsUsed, credits } = input;
  const resetAfterSeconds = calculateResetAfterSeconds(resetAt);
  const resetFormatted = hasResetTimestamp(resetAt) ? formatResetTime(resetAt) : null;
  const hasFiniteUsedPercent = isFiniteNumber(usedPercent);
  const window: UsageWindow<Input['usedPercent'], NonNullable<Input['windowSeconds']> | null, Input['resetAt']> = {
    usedPercent,
    remainingPercent: hasFiniteUsedPercent ? Math.max(0, 100 - usedPercent) : null,
    windowSeconds: windowSeconds ?? null,
    resetAfterSeconds,
    resetAt: input.resetAt,
    resetAtFormatted: resetFormatted,
    resetAfterFormatted: resetFormatted
  };
  if (valueLabel) window.valueLabel = valueLabel;
  if (value) window.value = value;
  if (creditsUsed !== undefined) window.creditsUsed = creditsUsed;
  if (credits) window.credits = credits;
  return window;
};

export const buildResult = <ProviderId extends string | null, ProviderName extends string | null, Usage = ProviderUsage>({ providerId, providerName, ok, configured, usage, error, planLabel, accountLabel, accountSource }: QuotaResultInput<ProviderId, ProviderName, Usage>): QuotaResult<ProviderId, ProviderName, Usage> => {
  const result: QuotaResult<ProviderId, ProviderName, Usage> = { providerId, providerName, ok, configured, usage: usage ?? null, fetchedAt: Date.now() };
  if (error) result.error = error;
  if (planLabel) result.planLabel = planLabel;
  if (accountLabel) result.accountLabel = accountLabel;
  if (accountSource) result.accountSource = accountSource;
  return result;
};

type DurationInput = [duration: unknown, unit: unknown];

export const durationToLabel = (...[duration, unit]: DurationInput) => {
  if (!duration || !unit) return 'limit';
  if (unit === 'TIME_UNIT_MINUTE') return `${duration}m`;
  if (unit === 'TIME_UNIT_HOUR') return `${duration}h`;
  if (unit === 'TIME_UNIT_DAY') return `${duration}d`;
  return 'limit';
};

export const durationToSeconds = (...[duration, unit]: DurationInput) => {
  if (!duration || !unit) return null;
  if (unit === 'TIME_UNIT_MINUTE') return +duration * 60;
  if (unit === 'TIME_UNIT_HOUR') return +duration * 3600;
  if (unit === 'TIME_UNIT_DAY') return +duration * 86400;
  return null;
};

export const formatMoney = (value: number | null) => {
  if (value === null || !Number.isFinite(value)) return null;
  return value.toFixed(2);
};

export const formatCredits = (value: number) => {
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded)
    ? rounded.toLocaleString('en-US')
    : rounded.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
};
