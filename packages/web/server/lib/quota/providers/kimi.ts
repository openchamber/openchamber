import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import { readConfigLayers } from '../../opencode/config-files.js';
import { isRecord, toProviderEntity } from '../../opencode/config-v2.js';
import {
  normalizeAuthEntry,
  buildResult,
  toUsageWindow,
  asNonEmptyString,
  formatMoney,
  asObject
} from '../utils/index.js';
import {
  asKimiPayload,
  kimiUsageWindows,
  resolveMoonshotBalanceTarget,
  type MoonshotBalanceTarget,
} from './kimi-windows.js';

export interface KimiDependencies {
  readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
  fetchImpl?: typeof fetch;
}

const hasBalanceData = (value: unknown): value is { data?: unknown } => asObject(value) !== null;
const hasBalance = (value: unknown): value is { available_balance?: unknown } => asObject(value) !== null;
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const hasAuthFields = (value: unknown): value is { key?: unknown; token?: unknown } => value != null;

const resolveConfiguredBaseUrl = (alias: string): string | null => {
  try {
    const { mergedConfig } = readConfigLayers();
    const readBaseURL = (sectionKey: string) => {
      const section = mergedConfig?.[sectionKey];
      return isRecord(section) ? asNonEmptyString(toProviderEntity(section[alias]).settings?.baseURL) : null;
    };
    return readBaseURL('providers') ?? readBaseURL('provider');
  } catch {
    return null;
  }
};

const fetchMoonshotBalanceWindows = async (
  apiKey: string,
  target: MoonshotBalanceTarget,
  fetchImpl: typeof fetch,
  refreshSignal: AbortSignal
) => {
  try {
    const response = await fetchImpl(target.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.any([refreshSignal, AbortSignal.timeout(5_000)])
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const data = hasBalanceData(payload) ? payload.data : null;
    const balance = hasBalance(data) ? data.available_balance : null;
    if (!isFiniteNumber(balance)) return null;
    return {
      credits_balance: toUsageWindow({
        usedPercent: null,
        windowSeconds: null,
        resetAt: null,
        valueLabel: `${target.currencySymbol}${formatMoney(balance)}`
      })
    };
  } catch {
    return null;
  }
};

export const providerId = 'kimi-for-coding';
export const providerName = 'Kimi for Coding';
const aliases = ['kimi-code-plan-cn', 'kimi-for-coding', 'kimi', 'kimi-code-plan-global'];

const collectApiKeys = (auth: LegacyAuthFile) => {
  const keys = [];
  const seen = new Set();
  for (const alias of aliases) {
    const rawEntry: unknown = normalizeAuthEntry(auth?.[alias] ?? null);
    const entry = hasAuthFields(rawEntry) ? rawEntry : null;
    const apiKey = asNonEmptyString(entry?.key) ?? asNonEmptyString(entry?.token);
    const endpoint = alias === 'kimi-code-plan-global'
      ? 'https://api.kimi.ai/coding/v1/usages'
      : 'https://api.kimi.com/coding/v1/usages';
    const identity = JSON.stringify([endpoint, apiKey]);
    if (apiKey && !seen.has(identity)) {
      seen.add(identity);
      keys.push({ alias, apiKey, endpoint });
    }
  }
  return keys;
};

export const isConfigured = (auth: LegacyAuthFile) => collectApiKeys(auth).length > 0;

export const fetchQuota = async ({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: KimiDependencies = {}) => {
  const apiKeys = collectApiKeys(await readAuth());

  if (apiKeys.length === 0) {
    return buildResult({
      providerId,
      providerName,
      ok: false,
      configured: false,
      error: 'Not configured'
    });
  }

  try {
    const refreshSignal = AbortSignal.timeout(25_000);
    let firstError = null;
    for (const { alias, apiKey, endpoint } of apiKeys) {
      refreshSignal.throwIfAborted();
      const response = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.any([refreshSignal, AbortSignal.timeout(5_000)])
      });

      if (response.ok) {
        const windows = kimiUsageWindows(asKimiPayload(await response.json()));

        return buildResult({
          providerId,
          providerName,
          ok: true,
          configured: true,
          usage: { windows }
        });
      }

      if (response.status === 401 || response.status === 403) {
        const balanceTarget = resolveMoonshotBalanceTarget(alias, resolveConfiguredBaseUrl(alias));
        const balanceWindows = await fetchMoonshotBalanceWindows(apiKey, balanceTarget, fetchImpl, refreshSignal);
        if (balanceWindows) {
          return buildResult({
            providerId,
            providerName,
            ok: true,
            configured: true,
            usage: { windows: balanceWindows }
          });
        }
        firstError ??= `API error: ${response.status}`;
        continue;
      }

      return buildResult({
        providerId,
        providerName,
        ok: false,
        configured: true,
        error: `API error: ${response.status}`
      });
    }

    return buildResult({
      providerId,
      providerName,
      ok: false,
      configured: true,
      error: firstError ?? 'Request failed'
    });
  } catch (error) {
    return buildResult({
      providerId,
      providerName,
      ok: false,
      configured: true,
      error: error instanceof Error ? error.message : 'Request failed'
    });
  }
};
