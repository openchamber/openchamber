import { binding } from '../../../native.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { normalizeAuthEntry, buildResult } from '../utils/index.js';
import { fetchOpenCodeZenUsage } from './opencode-zen.js';
import { asAuthFields, type AuthFields } from './fields.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { OpenCodeZenCredential } from './opencode-zen.js';

export { parseConsoleBudget } from './opencode-zen.js';
export const providerId = 'opencode';
export const providerName = 'OpenCode Zen';
const select = binding<(entry: AuthFields | null | undefined) => OpenCodeZenCredential | null>('quota.zen');
const credential = (auth: LegacyAuthFile) => select(asAuthFields(normalizeAuthEntry(auth[providerId])));
export const isConfigured = (auth: LegacyAuthFile) => Boolean(credential(auth));
export async function fetchQuota({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy } = {}) {
  try {
    const login = credential(await readAuth());
    if (!login) return buildResult({ providerId, providerName, configured: false, ok: false, error: 'Not configured' });
    const { windows, models } = await fetchOpenCodeZenUsage(login, fetchImpl);
    return buildResult({ providerId, providerName, configured: true, ok: true,
      usage: { windows, models: Object.keys(models).length ? models : undefined } });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
