import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import { readConfigLayers } from '../../opencode/config-files.js';
import {
  resolveConfigApiKey,
  getAuthEntry,
  normalizeAuthEntry,
  buildResult
} from '../utils/index.js';
import { envelopeError, hasPayloadFields, planLabelFrom, usageWindowsFrom } from './zhipuai-windows.js';
import { readTeamQuotaAfterFailure } from './zhipuai-team-quota.js';

export const providerId = 'zhipuai-coding-plan';
export const providerName = 'Zhipu AI Coding Plan';
const aliases = ['zhipuai-coding-plan', 'zhipuai', 'zhipu'] as const;

const hasAuthFields = (value: unknown): value is { key?: unknown; token?: unknown } => value != null;
const hasProviderAliases = (value: unknown): value is Partial<Record<typeof aliases[number], unknown>> => value != null;
const hasProviderOptions = (value: unknown): value is { options?: unknown } => value != null;
const hasApiKey = (value: unknown): value is { apiKey?: unknown } => value != null;

function getApiKey(auth: LegacyAuthFile) {
  const rawEntry: unknown = normalizeAuthEntry(getAuthEntry(auth, aliases));
  const entry = hasAuthFields(rawEntry) ? rawEntry : null;
  const apiKeyFromAuth = entry?.key ?? entry?.token;

  if (apiKeyFromAuth) {
    return apiKeyFromAuth;
  }

  try {
    const { mergedConfig } = readConfigLayers();

    for (const alias of aliases) {
      const provider = mergedConfig?.provider;
      const providerConfig = hasProviderAliases(provider) ? provider[alias] : undefined;
      const options = hasProviderOptions(providerConfig) ? providerConfig.options : undefined;
      if (hasApiKey(options) && options.apiKey) {
        const key: unknown = resolveConfigApiKey(options.apiKey);
        return key;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export const isConfigured = (auth: LegacyAuthFile) => {
  return Boolean(getApiKey(auth));
};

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

  try {
    const response = await fetchWithOutboundProxy('https://open.bigmodel.cn/api/monitor/usage/quota/limit', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      return buildResult({
        providerId,
        providerName,
        ok: false,
        configured: true,
        error: `API error: ${response.status}`
      });
    }

    const rawPayload: unknown = await response.json();
    const payload = hasPayloadFields(rawPayload) ? rawPayload : null;

    const failure = envelopeError(payload);
    if (failure) {
      return buildResult({
        providerId,
        providerName,
        configured: true,
        ...await readTeamQuotaAfterFailure(`${apiKey}`, payload, failure)
      });
    }

    return buildResult({
      providerId,
      providerName,
      ok: true,
      configured: true,
      usage: { windows: usageWindowsFrom(payload) },
      planLabel: planLabelFrom(payload)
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
