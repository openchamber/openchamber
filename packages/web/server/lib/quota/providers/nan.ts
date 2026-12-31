import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { z } from 'zod';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
import {
  getAuthEntry,
  normalizeAuthEntry,
  buildResult,
  toUsageWindow,
  toNumber,
  toTimestamp,
  formatCredits,
  asNonEmptyString,
  requestFailureMessage,
} from '../utils/index.js';

interface NanPayload {
  credits?: unknown;
  totals?: unknown;
  all_time?: unknown;
}

interface NanCredits {
  allowance?: unknown;
  used?: unknown;
  remaining?: unknown;
  pack_credits?: unknown;
  pack_expires_at?: unknown;
  frozen?: unknown;
  period_end?: unknown;
  model_limits?: unknown;
}

interface NanModelLimit {
  model?: unknown;
  used_credits?: unknown;
  limit_credits?: unknown;
  limit_reached?: unknown;
}

interface NanTotals {
  total_tokens?: unknown;
  api_requests?: unknown;
  credits?: unknown;
}

const hasValue = (value: unknown): value is Record<string, unknown> => value !== null && value !== undefined;
const asPayload = z.custom<NanPayload | null>(hasValue).catch(null).parse;
const asCredits = z.custom<NanCredits | null>(hasValue).catch(null).parse;
const asModelLimit = z.custom<NanModelLimit | null>(hasValue).catch(null).parse;
const asTotals = z.custom<NanTotals | null>(hasValue).catch(null).parse;

const hasAuthFields = (value: unknown): value is { key?: unknown; token?: unknown } => value != null;

export const providerId = 'nan';
export const providerName = 'NaN Builders';
const aliases = ['nan', 'nan-builders', 'nanbuilders', 'nan_builders'];
const NAN_USAGE_URL = 'https://api.nan.builders/v1/usage';
const NAN_WINDOW_SECONDS = 30 * 86400;

const getApiKey = (auth: LegacyAuthFile): string | null => {
  const rawEntry: unknown = normalizeAuthEntry(getAuthEntry(auth, aliases));
  const entry = hasAuthFields(rawEntry) ? rawEntry : null;
  const apiKey = asNonEmptyString(entry?.key) ?? asNonEmptyString(entry?.token);
  return apiKey;
};

export const isConfigured = (auth: LegacyAuthFile) => Boolean(getApiKey(auth));

export const fetchQuota = async () => {
  const apiKey = getApiKey(await readOpenCodeCredentials());

  if (!apiKey) {
    return buildResult({
      providerId,
      providerName,
      ok: false,
      configured: false,
      error: 'Not configured'
    });
  }

  const timeoutSignal = AbortSignal.timeout(15_000);

  try {
    const response = await fetchWithOutboundProxy(NAN_USAGE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Accept-Encoding': 'identity'
      },
      redirect: 'error',
      signal: timeoutSignal
    });

    if (!response.ok) {
      return buildResult({
        providerId,
        providerName,
        ok: false,
        configured: true,
        error: response.status === 401 || response.status === 403
          ? 'Session expired — please re-authenticate with NaN Builders'
          : response.status === 402
            ? 'Out of credits'
            : `API error: ${response.status}`
      });
    }

    const payload = asPayload(await response.json());
    const credits = asCredits(payload?.credits);
    const windows: Record<string, UsageWindow> = {};
    const models: Record<string, { windows: Record<string, UsageWindow> }> = {};

    if (credits) {
      const allowance = toNumber(credits.allowance);
      const used = toNumber(credits.used);
      const remaining = toNumber(credits.remaining);
      const rawSpent = used ?? (allowance !== null && remaining !== null ? Math.max(0, allowance - remaining) : null);
      const spent = rawSpent === null ? null : Math.max(0, rawSpent);
      const frozen = Boolean(credits.frozen);
      const resetAt = toTimestamp(credits.period_end);
      const usedPercent = frozen
        ? 100
        : (allowance !== null && allowance > 0 && spent !== null
            ? Math.max(0, Math.min(100, (spent / allowance) * 100))
            : null);

      if (spent !== null && allowance !== null && allowance > 0) {
        windows.billing_cycle = toUsageWindow({
          usedPercent,
          windowSeconds: null,
          resetAt,
          valueLabel: `${formatCredits(spent)} of ${formatCredits(allowance)} credits`,
          credits: { used: spent, limit: allowance }
        });
      } else if (spent !== null || allowance !== null) {
        windows.billing_cycle = toUsageWindow({
          usedPercent,
          windowSeconds: null,
          resetAt,
          valueLabel: `${formatCredits(spent ?? allowance ?? 0)} credits`
        });
      }

      const packCredits = toNumber(credits.pack_credits);
      const packLabel = packCredits !== null ? formatCredits(packCredits) : null;
      if (packCredits !== null && packCredits > 0 && packLabel !== null) {
        windows.purchased_credits = toUsageWindow({
          usedPercent: null,
          windowSeconds: null,
          resetAt: toTimestamp(credits.pack_expires_at),
          valueLabel: `${packLabel} credits`
        });
      }

      const modelLimits = Array.isArray(credits.model_limits) ? credits.model_limits : [];
      for (const rawLimit of modelLimits) {
        const limitEntry = asModelLimit(rawLimit);
        const model = asNonEmptyString(limitEntry?.model)?.trim() ?? '';
        const limit = toNumber(limitEntry?.limit_credits);
        const usedCredits = Math.max(0, toNumber(limitEntry?.used_credits) ?? 0);
        if (!model || limit === null || limit <= 0) continue;

        const percent = limitEntry?.limit_reached
          ? 100
          : Math.max(0, Math.min(100, (usedCredits / limit) * 100));
        models[model] = {
          windows: {
            billing_cycle: toUsageWindow({
              usedPercent: percent,
              windowSeconds: null,
              resetAt,
              valueLabel: `${formatCredits(usedCredits)} of ${formatCredits(limit)} credits`,
              credits: { used: usedCredits, limit }
            })
          }
        };
      }
    }

    if (Object.keys(windows).length === 0) {
      const totals = asTotals(payload?.totals);
      const totalTokens = toNumber(totals?.total_tokens);
      const totalLabel = totalTokens !== null ? formatCredits(totalTokens) : null;
      if (totalTokens !== null && totalLabel !== null) {
        windows.usage = toUsageWindow({
          usedPercent: null,
          windowSeconds: NAN_WINDOW_SECONDS,
          resetAt: null,
          valueLabel: `${totalLabel} tokens`
        });
      }
    }

    if (Object.keys(windows).length === 0) {
      return buildResult({
        providerId,
        providerName,
        ok: false,
        configured: true,
        error: 'No quota data in response'
      });
    }

    return buildResult({
      providerId,
      providerName,
      ok: true,
      configured: true,
      usage: {
        windows,
        models: Object.keys(models).length ? models : undefined
      }
    });
  } catch (error) {
    return buildResult({
      providerId,
      providerName,
      ok: false,
      configured: true,
      error: requestFailureMessage(error, timeoutSignal)
    });
  }
};
