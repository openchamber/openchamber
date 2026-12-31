import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { readConfigLayers } from '../../opencode/config-files.js';
import { getAuthEntry, normalizeAuthEntry, resolveConfigApiKey, buildResult } from '../utils/index.js';
import { asAuthFields } from './fields.js';
import { readTeamQuotaAfterFailure } from './zhipuai-team-quota.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';

export const providerId = 'zhipuai-coding-plan';
export const providerName = 'Zhipu AI Coding Plan';
const configuredKey = binding<(config: ReturnType<typeof readConfigLayers>, resolve: typeof resolveConfigApiKey) => string | null>('quota.zhipuKey');
function key(auth: LegacyAuthFile) {
  const entry = asAuthFields(normalizeAuthEntry(getAuthEntry(auth, [providerId, 'zhipuai', 'zhipu'])));
  const token = entry?.key ?? entry?.token;
  if (token) return token;
  try { return configuredKey(readConfigLayers(), resolveConfigApiKey); } catch { return null; }
}
export const isConfigured = (auth: LegacyAuthFile) => Boolean(key(auth));
export async function fetchQuota() {
  const token = key(await readOpenCodeCredentials());
  if (!token) return normalize(providerId, providerName);
  try {
    const response = await fetchWithOutboundProxy('https://open.bigmodel.cn/api/monitor/usage/quota/limit', {
      method: 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const payload = response.ok ? await response.json() : null;
    const result = normalize(providerId, providerName, { status: response.status, body: JSON.stringify(payload) });
    if (response.ok && result.error) return buildResult({ providerId, providerName, configured: true,
      ...await readTeamQuotaAfterFailure(String(token), payload, result.error) });
    return result;
  } catch (error) {
    return buildResult({ providerId, providerName, ok: false, configured: true,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
