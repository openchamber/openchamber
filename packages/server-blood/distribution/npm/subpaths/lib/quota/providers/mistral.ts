import { normalize, quotaReader } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { buildResult } from '../utils/index.js';
import { fetchMistralUsage } from './mistral-billing.js';

export const providerId = 'mistral';
export const providerName = 'Mistral';
const reader = quotaReader(providerId, providerName, [providerId], '');
export const isConfigured = reader.isConfigured;
export async function fetchQuota() {
  const token = reader.token(reader.entryOf(await readOpenCodeCredentials()));
  if (!token) return normalize(providerId, providerName);
  try {
    const { windows, planLabel } = await fetchMistralUsage(String(token), fetchWithOutboundProxy);
    return buildResult({ providerId, providerName, configured: true, ok: true, usage: { windows }, planLabel });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
