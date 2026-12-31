import { binding } from '../../../native.js';
import { quotaReader } from '../../../quota-reader.js';
import { readConfigLayers } from '../../opencode/config-files.js';
import { isRecord, toProviderEntity } from '../../opencode/config-v2.js';
import { asNonEmptyString } from '../utils/index.js';
import type * as Api from '../../../../contracts/lib/quota/providers/openrouter.js';

export const providerId = 'openrouter';
export const providerName = 'OpenRouter';
export const resolveResetAt = binding<typeof Api.resolveResetAt>('quota.reset');
function endpoint() {
  const fallback = 'https://openrouter.ai/api/v1/key';
  try {
    const { mergedConfig } = readConfigLayers();
    for (const key of ['providers', 'provider']) {
      const section = mergedConfig?.[key];
      if (!isRecord(section)) continue;
      const base = asNonEmptyString(toProviderEntity(section.openrouter).settings?.baseURL)?.replace(/\/+$/, '');
      if (base) return `${base}/key`;
    }
  } catch { return fallback; }
  return fallback;
}
const reader = quotaReader(providerId, providerName, [providerId], endpoint);
export const isConfigured = reader.isConfigured;
export const fetchQuota = () => reader.fetchAuth();
