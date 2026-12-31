import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { buildResult, normalizeAuthEntry } from '../utils/index.js';
import { asKimiPayload, kimiUsageWindows } from './kimi-windows.js';
import type { KimiDependencies } from '../../../../contracts/lib/quota/providers/kimi.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';

export const providerId = 'kimi-for-coding';
export const providerName = 'Kimi for Coding';
const keys = binding<(auth: LegacyAuthFile, normalize: typeof normalizeAuthEntry) => [string, string][]>('quota.kimi');
export const isConfigured = (auth: LegacyAuthFile) => keys(auth, normalizeAuthEntry).length > 0;
export async function fetchQuota({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: KimiDependencies = {}) {
  const choices = keys(await readAuth(), normalizeAuthEntry);
  if (!choices.length) return normalize(providerId, providerName);
  try {
    const deadline = AbortSignal.timeout(25000);
    const signal = () => AbortSignal.any([deadline, AbortSignal.timeout(5000)]);
    let first;
    for (const [key, url] of choices) {
      deadline.throwIfAborted();
      const Authorization = `Bearer ${key}`;
      const response = await fetchImpl(url, {
        method: 'GET', headers: { Authorization, 'Content-Type': 'application/json' }, signal: signal(),
      });
      if (response.ok) {
        const windows = kimiUsageWindows(asKimiPayload(await response.json()));
        return buildResult({ providerId, providerName, configured: true, ok: true, usage: { windows } });
      }
      const status = response.status;
      if (status !== 401 && status !== 403) return normalize(providerId, providerName, { status });
      first ??= status;
      try {
        const extra = await fetchImpl('https://api.moonshot.ai/v1/users/me/balance', {
          method: 'GET', headers: { Authorization }, signal: signal(),
        });
        if (extra.ok) {
          const result = normalize(providerId, providerName, { status }, { status: extra.status, body: JSON.stringify(await extra.json()) });
          if (result.ok) return result;
        }
      } catch { continue; }
    }
    return normalize(providerId, providerName, { status: first ?? 401 });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
