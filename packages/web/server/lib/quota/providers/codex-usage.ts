import { z } from 'zod';
import type { UsageWindow } from '../utils/contracts.js';
import {
  toUsageWindow,
  toNumber,
  toTimestamp,
  resolveWindowLabel,
  asNonEmptyString,
  formatCredits,
  formatMoney
} from '../utils/index.js';
import type { CodexCredentialEntry } from './codex-credential.js';

export interface CodexFields {
  access?: unknown;
  token?: unknown;
  accountId?: unknown;
  rate_limit?: unknown;
  primary_window?: unknown;
  secondary_window?: unknown;
  credits?: unknown;
  limit_window_seconds?: unknown;
  used_percent?: unknown;
  reset_at?: unknown;
  balance?: unknown;
  unlimited?: unknown;
  spend_control?: unknown;
  individual_limit?: unknown;
  used?: unknown;
  limit?: unknown;
  unit?: unknown;
  email?: unknown;
  account_id?: unknown;
  error?: unknown;
  type?: unknown;
}

const hasFields = (value: unknown): value is CodexFields => value !== null && value !== undefined;
export const asFields = z.custom<CodexFields | null>(hasFields).catch(null).parse;

export const codexUsageWindows = (payload: CodexFields | null) => {
  const primary = asFields(asFields(payload?.rate_limit)?.primary_window) ?? null;
  const secondary = asFields(asFields(payload?.rate_limit)?.secondary_window) ?? null;
  const credits = asFields(payload?.credits) ?? null;

  const windows: Record<string, UsageWindow<number | null, number | null, number | null>> = {};
  if (primary) {
    const windowSeconds = toNumber(primary.limit_window_seconds);
    windows[resolveWindowLabel(windowSeconds)] = toUsageWindow({
      usedPercent: toNumber(primary.used_percent),
      windowSeconds,
      resetAt: toTimestamp(primary.reset_at)
    });
  }
  if (secondary) {
    const windowSeconds = toNumber(secondary.limit_window_seconds);
    windows[resolveWindowLabel(windowSeconds)] = toUsageWindow({
      usedPercent: toNumber(secondary.used_percent),
      windowSeconds,
      resetAt: toTimestamp(secondary.reset_at)
    });
  }
  if (credits) {
    const balance = toNumber(credits.balance);
    const unlimited = Boolean(credits.unlimited);
    const label = unlimited
      ? 'Unlimited'
      : balance !== null
        ? formatCredits(balance)
        : null;
    windows.credits_balance = toUsageWindow({
      usedPercent: null,
      windowSeconds: null,
      resetAt: null,
      valueLabel: label
    });
  }

  const spendLimit = asFields(asFields(payload?.spend_control)?.individual_limit);
  if (spendLimit) {
    const used = toNumber(spendLimit.used);
    const limit = toNumber(spendLimit.limit);
    const isUsd = spendLimit.unit === 'usd';
    const valueLabel = used !== null && limit !== null
      ? isUsd
        ? `$${formatMoney(used)} / $${formatMoney(limit)}`
        : `${used.toFixed(0)} / ${limit.toFixed(0)} used`
      : null;
    windows[isUsd ? 'usage' : 'credits'] = toUsageWindow({
      usedPercent: toNumber(spendLimit.used_percent),
      windowSeconds: null,
      resetAt: null,
      valueLabel
    });
  }
  return windows;
};

export const codexStoredLabel = (entry: CodexCredentialEntry | null, payload: CodexFields | null) => {
  const storedId = asNonEmptyString(entry?.accountId);
  const returnedId = asNonEmptyString(payload?.account_id);
  return storedId && returnedId && storedId !== returnedId ? null : asNonEmptyString(entry?.label);
};
