import type { TokenWindowLimit, UsageWindow } from '../utils/contracts.js';
import {
  toUsageWindow,
  toNumber,
  asNonEmptyString,
  resolveWindowSeconds,
  resolveWindowLabel,
  normalizeTimestamp
} from '../utils/index.js';

export interface EnvelopeFields {
  code?: unknown;
  success?: unknown;
  msg?: unknown;
}

export type QuotaEnvelope = EnvelopeFields & { data?: unknown };

interface CodingPlanLimitFields extends TokenWindowLimit {
  type?: unknown;
  currentValue?: unknown;
  remaining?: unknown;
  usage?: unknown;
  percentage?: unknown;
  nextResetTime?: unknown;
}

export const hasPayloadFields = (value: unknown): value is QuotaEnvelope => value != null;
export const hasDataFields = (value: unknown): value is { limits?: unknown; level?: unknown } => value != null;
const hasLimitFields = (value: unknown): value is CodingPlanLimitFields => value != null;
export const isLimitArray = (value: unknown): value is unknown[] => Array.isArray(value);
export const isNumber = (value: unknown): value is number => typeof value === 'number';
export const isCreditLimit = (value: unknown): value is CodingPlanLimitFields =>
  hasLimitFields(value) && (value.type === 'TOKENS_LIMIT' || value.type === 'CREDIT_LIMIT');
export const isTimeLimit = (value: unknown): value is CodingPlanLimitFields =>
  hasLimitFields(value) && value.type === 'TIME_LIMIT';

const formatCreditAmount = (value: number) => {
  if (value < 1000) return value.toLocaleString('en-US');
  return `${Math.round(value / 100) / 10}k`;
};

export const formatCreditValueLabel = (limit: CodingPlanLimitFields) => {
  const used = toNumber(limit?.currentValue);
  const total = toNumber(limit?.usage);
  if (used === null || total === null) return null;
  return `${formatCreditAmount(used)} / ${formatCreditAmount(total)} credits`;
};

export const creditAmounts = (limit: CodingPlanLimitFields) => {
  const used = toNumber(limit?.currentValue);
  const total = toNumber(limit?.usage);
  const remaining = toNumber(limit?.remaining);
  if (used === null || total === null || used < 0 || total <= 0) return undefined;
  return remaining === null || remaining < 0 ? { used, limit: total } : { used, limit: total, remaining };
};

const resolveUsedPercent = (limit: CodingPlanLimitFields) => {
  const percentage = toNumber(limit?.percentage);
  if (percentage !== null) {
    return percentage;
  }
  const used = toNumber(limit?.currentValue);
  const total = toNumber(limit?.usage);
  if (used === null || total === null || total <= 0) return null;
  return Math.round((used / total) * 100);
};

export const envelopeError = (payload: EnvelopeFields | null | undefined) => {
  const code = payload?.code;
  if (payload?.success !== false && !(code !== undefined && code !== null && code !== 200)) {
    return null;
  }
  const msg = asNonEmptyString(payload?.msg);
  return msg ?? `API error: ${code ?? 'unknown'}`;
};

export const usageWindowsFrom = (payload: QuotaEnvelope | null) => {
  const data = hasDataFields(payload?.data) ? payload.data : null;
  const limits = isLimitArray(data?.limits) ? data.limits : [];

  const windows: Record<string, UsageWindow<number | null, number | null, number | null>> = {};

  for (const limit of limits.filter(isCreditLimit)) {
    const windowSeconds = resolveWindowSeconds(limit);
    const windowLabel = resolveWindowLabel(windowSeconds);
    const resetAt = limit?.nextResetTime ? normalizeTimestamp(limit.nextResetTime) : null;

    windows[windowLabel] = toUsageWindow({
      usedPercent: resolveUsedPercent(limit),
      windowSeconds,
      resetAt,
      valueLabel: formatCreditValueLabel(limit),
      credits: creditAmounts(limit)
    });
  }

  const mcpToolsTimeLimit = limits.find(isTimeLimit);
  if (mcpToolsTimeLimit) {
    const monthSeconds = 30 * 24 * 60 * 60;
    const resetAt = mcpToolsTimeLimit?.nextResetTime ? normalizeTimestamp(mcpToolsTimeLimit.nextResetTime) : null;
    const usedPercent = isNumber(mcpToolsTimeLimit.percentage) ? mcpToolsTimeLimit.percentage : null;

    windows['MCP Tools'] = toUsageWindow({
      usedPercent,
      windowSeconds: monthSeconds,
      resetAt
    });
  }

  return windows;
};

export const planLabelFrom = (payload: QuotaEnvelope | null) => {
  const data = hasDataFields(payload?.data) ? payload.data : null;
  return asNonEmptyString(data?.level);
};
