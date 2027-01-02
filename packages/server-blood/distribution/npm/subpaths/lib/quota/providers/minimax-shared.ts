import { binding } from '../../../native.js';
import { normalize, quotaReader } from '../../../quota-reader.js';
import { buildResult, toNumber } from '../utils/index.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { miniMaxStatusError } from './minimax-status.js';
import type { MiniMaxProviderOptions, MiniMaxQuotaOptions } from '../../../../contracts/lib/quota/providers/minimax-shared.js';

const usable = binding<(data: Parameters<typeof miniMaxStatusError>[0], status: typeof miniMaxStatusError) => boolean>('quota.plan');
const TEXT_MODELS = ['general', 'chat', 'text'];
function modelNameFails(payload: unknown) {
  const models = (payload as { model_remains?: unknown } | null)?.model_remains;
  if (!Array.isArray(models)) return false;
  const m3 = models.find(entry => {
    if (!entry || typeof entry !== 'object') return false;
    const name = (entry as { model_name?: unknown }).model_name;
    const count = toNumber((entry as { current_interval_total_count?: unknown }).current_interval_total_count);
    return Boolean(name) && /^minimax-m/i.test(String(name)) && count !== null && count > 0;
  });
  if (m3) return false;
  for (const entry of models) {
    if (!entry || typeof entry !== 'object') continue;
    const name = (entry as { model_name?: unknown }).model_name;
    if (!name) continue;
    if (typeof name !== 'string') return true;
    if (TEXT_MODELS.includes(name.toLowerCase())) return false;
  }
  return false;
}

export function createMiniMaxCodingPlanProvider({ providerId, providerName, aliases, tokenPlanUrl, codingPlanUrl }: MiniMaxProviderOptions) {
  const reader = quotaReader(providerId, providerName, aliases, tokenPlanUrl);
  const fetchQuota = async ({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: MiniMaxQuotaOptions = {}) => {
    const key = reader.token(reader.entryOf(await readAuth()));
    if (!key) return normalize(providerId, providerName);
    const reads = [];
    let chosen: unknown = null;
    for (const url of [tokenPlanUrl, codingPlanUrl]) {
      try {
        const response = await fetchImpl(url, {
          method: 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        });
        const payload = response.ok ? await response.json() : null;
        reads.push({ status: response.status, body: JSON.stringify(payload) });
        if (usable(payload, miniMaxStatusError)) { chosen = payload; break; }
      } catch { reads.push(null); }
    }
    if (chosen && modelNameFails(chosen)) return buildResult({ providerId, providerName, ok: false, configured: true, error: 'm.model_name.toLowerCase is not a function' });
    const result = normalize('minimax-coding-plan', providerName, ...reads);
    return { ...result, providerId };
  };
  return { providerId, providerName, isConfigured: reader.isConfigured, fetchQuota };
}
