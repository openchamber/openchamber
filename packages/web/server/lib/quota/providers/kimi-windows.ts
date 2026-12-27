import { z } from 'zod';
import type { UsageWindow } from '../utils/contracts.js';
import {
  toUsageWindow,
  toNumber,
  toTimestamp,
  durationToLabel,
  durationToSeconds,
  asObject
} from '../utils/index.js';

type KimiWindow = UsageWindow<number | null, number | null, number | null>;
type KimiWindows = Record<string, KimiWindow>;

interface KimiPayloadFields {
  usages?: unknown;
  usage?: unknown;
  limits?: unknown;
}

interface KimiUsageFields {
  used_ratio?: unknown;
  reset_time?: unknown;
  limit?: unknown;
  used?: unknown;
  remaining?: unknown;
  resetTime?: unknown;
}

interface KimiWindowFields {
  window?: unknown;
  detail?: unknown;
}

interface KimiRatioFields {
  limit_5h?: unknown;
  limit_7d?: unknown;
  limit_month_total?: unknown;
}

const hasPayloadFields = (value: unknown): value is KimiPayloadFields => asObject(value) !== null;
export const asKimiPayload = z.custom<KimiPayloadFields | null>(hasPayloadFields).catch(null).parse;
const hasUsageFields = (value: unknown): value is KimiUsageFields => asObject(value) !== null;
const hasRatioFields = (value: unknown): value is KimiRatioFields => asObject(value) !== null;
const hasLegacyWindowFields = (value: unknown): value is KimiWindowFields => value != null;
const hasDetailFields = (value: unknown): value is KimiUsageFields => value != null;
const hasDurationFields = (value: unknown): value is { duration?: unknown; timeUnit?: unknown } => value != null;
const isLimitArray = (value: unknown): value is unknown[] => Array.isArray(value);

const FIVE_HOUR_SECONDS = 5 * 60 * 60;
const RESET_PRECISION_MS = 1000;

const RATIO_WINDOWS = [
  { key: 'limit_5h', label: '5h', windowSeconds: FIVE_HOUR_SECONDS },
  { key: 'limit_7d', label: 'weekly', windowSeconds: 7 * 24 * 60 * 60 },
  { key: 'limit_month_total', label: 'monthly', windowSeconds: null }
] as const;

const toRatioPercent = (entry: KimiUsageFields) => {
  const ratio = toNumber(entry?.used_ratio);
  return ratio === null ? null : Math.max(0, Math.min(100, ratio * 100));
};

const ratioWindows = (usages: KimiRatioFields) => {
  const windows: KimiWindows = {};
  for (const { key, label, windowSeconds } of RATIO_WINDOWS) {
    const entry = usages[key];
    if (!hasUsageFields(entry)) continue;
    const usedPercent = toRatioPercent(entry);
    if (usedPercent === null) continue;
    windows[label] = toUsageWindow({
      usedPercent,
      windowSeconds,
      resetAt: toTimestamp(entry.reset_time)
    });
  }
  return windows;
};

const computeUsedPercent = (total: number | null, used: number | null, remaining: number | null) => {
  if (!total) return null;
  if (used !== null) {
    return Math.max(0, Math.min(100, (used / total) * 100));
  }
  if (remaining !== null) {
    return Math.max(0, Math.min(100, 100 - (remaining / total) * 100));
  }
  return null;
};

const countedWindows = (payload: KimiPayloadFields | null) => {
  const windows: KimiWindows = {};
  const usage = payload?.usage;
  if (hasUsageFields(usage)) {
    windows.weekly = toUsageWindow({
      usedPercent: computeUsedPercent(toNumber(usage.limit), toNumber(usage.used), toNumber(usage.remaining)),
      windowSeconds: null,
      resetAt: toTimestamp(usage.resetTime)
    });
  }

  const limits = isLimitArray(payload?.limits) ? payload.limits : [];
  for (const limit of limits) {
    const window = hasLegacyWindowFields(limit) ? limit.window : undefined;
    const rawDetail = hasLegacyWindowFields(limit) ? limit.detail : undefined;
    const detail = hasDetailFields(rawDetail) ? rawDetail : undefined;
    const { duration, timeUnit } = hasDurationFields(window) ? window : {};
    const rawLabel = durationToLabel(duration, timeUnit);
    const windowSeconds = durationToSeconds(duration, timeUnit);
    const label = windowSeconds === FIVE_HOUR_SECONDS ? `Rate Limit (${rawLabel})` : rawLabel;
    windows[label] = toUsageWindow({
      usedPercent: computeUsedPercent(toNumber(detail?.limit), toNumber(detail?.used), toNumber(detail?.remaining)),
      windowSeconds,
      resetAt: toTimestamp(detail?.resetTime)
    });
  }
  return windows;
};

const resetsAgree = (ratio: KimiWindow, countedResetAt: number) =>
  !ratio.resetAt || Math.abs(ratio.resetAt - countedResetAt) <= RESET_PRECISION_MS;

const replaceZeroFiveHourWithCurrentCount = (windows: KimiWindows, payload: KimiPayloadFields | null) => {
  const ratio = windows['5h'];
  if (ratio?.usedPercent !== 0) return windows;
  const counted = Object.values(countedWindows(payload)).find((entry) => entry.windowSeconds === FIVE_HOUR_SECONDS);
  if (!counted?.usedPercent || !counted.resetAt || counted.resetAt <= Date.now()) return windows;
  return resetsAgree(ratio, counted.resetAt) ? { ...windows, '5h': counted } : windows;
};

export const MOONSHOT_GLOBAL_BALANCE_URL = 'https://api.moonshot.ai/v1/users/me/balance';
export const MOONSHOT_CN_BALANCE_URL = 'https://api.moonshot.cn/v1/users/me/balance';

export interface MoonshotBalanceTarget {
  url: string;
  currencySymbol: '$' | '¥';
}

const MOONSHOT_GLOBAL_TARGET: MoonshotBalanceTarget = {
  url: MOONSHOT_GLOBAL_BALANCE_URL,
  currencySymbol: '$',
};

const MOONSHOT_CN_TARGET: MoonshotBalanceTarget = {
  url: MOONSHOT_CN_BALANCE_URL,
  currencySymbol: '¥',
};

const moonshotHostFromBaseUrl = (baseUrl: string | null | undefined): 'api.moonshot.cn' | 'api.moonshot.ai' | null => {
  if (!baseUrl) return null;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'api.moonshot.cn' || host === 'api.moonshot.ai') return host;
    return null;
  } catch {
    return null;
  }
};

export const resolveMoonshotBalanceTarget = (
  alias: string,
  configuredBaseUrl?: string | null,
): MoonshotBalanceTarget => {
  const host = moonshotHostFromBaseUrl(configuredBaseUrl);
  if (host === 'api.moonshot.cn') return MOONSHOT_CN_TARGET;
  if (host === 'api.moonshot.ai') return MOONSHOT_GLOBAL_TARGET;
  return alias === 'kimi-code-plan-cn' ? MOONSHOT_CN_TARGET : MOONSHOT_GLOBAL_TARGET;
};

export const kimiUsageWindows = (payload: KimiPayloadFields | null) => {
  const usages = payload?.usages;
  return hasRatioFields(usages)
    ? replaceZeroFiveHourWithCurrentCount(ratioWindows(usages), payload)
    : countedWindows(payload);
};
