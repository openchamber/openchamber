import { z } from 'zod';
import { normalize } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { deleteLegacyOllamaCloudCredential } from '../credentials/store.js';
import { asNonEmptyString, buildResult, getAuthEntry, normalizeAuthEntry } from '../utils/index.js';
import { asAuthFields } from './fields.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { toUsageWindows as Transform } from '../../../../contracts/lib/quota/providers/ollama-cloud.js';

export const providerId = 'ollama-cloud';
export const providerName = 'Ollama Cloud';
function key(auth: LegacyAuthFile) {
  const entry = asAuthFields(normalizeAuthEntry(getAuthEntry(auth, [providerId, 'ollamacloud'])));
  return asNonEmptyString(entry?.key) ?? asNonEmptyString(entry?.token);
}
export const isConfigured = (auth: LegacyAuthFile) => Boolean(key(auth));
export const toUsageWindows: typeof Transform = z.unknown().transform(data =>
  normalize(providerId, providerName, { status: 200, body: JSON.stringify(data) }).usage?.windows ?? {}).parse;
const request = (method: string, token: string) => ({
  method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000),
});
export async function fetchOllamaCloudUsage(token: string, fetchImpl = fetch) {
  const response = await fetchImpl('https://ollama.com/api/balance', request('GET', token));
  const body = response.ok ? JSON.stringify(await response.json()) : undefined;
  const result = normalize(providerId, providerName, { status: response.status, body });
  if (!result.usage) throw new Error(result.error);
  return result.usage.windows;
}
export async function fetchOllamaCloudPlan(token: string, fetchImpl = fetch) {
  const response = await fetchImpl('https://ollama.com/api/me', request('POST', token));
  return response.ok ? asNonEmptyString((await response.json())?.Plan) : null;
}
export async function fetchQuota() {
  deleteLegacyOllamaCloudCredential();
  const token = key(await readOpenCodeCredentials());
  if (!token) return normalize(providerId, providerName);
  try {
    const [windows, planLabel] = await Promise.all([
      fetchOllamaCloudUsage(token, fetchWithOutboundProxy),
      fetchOllamaCloudPlan(token, fetchWithOutboundProxy).catch(() => null),
    ]);
    return buildResult({ providerId, providerName, configured: true, ok: true, usage: { windows }, planLabel });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
