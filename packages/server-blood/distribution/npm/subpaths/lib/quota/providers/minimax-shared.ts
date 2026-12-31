import { binding } from '../../../native.js';
import { normalize, quotaReader } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { miniMaxStatusError } from './minimax-status.js';
import type { MiniMaxProviderOptions, MiniMaxQuotaOptions } from '../../../../contracts/lib/quota/providers/minimax-shared.js';

const usable = binding<(data: Parameters<typeof miniMaxStatusError>[0], status: typeof miniMaxStatusError) => boolean>('quota.plan');
export function createMiniMaxCodingPlanProvider({ providerId, providerName, aliases, tokenPlanUrl, codingPlanUrl }: MiniMaxProviderOptions) {
  const reader = quotaReader(providerId, providerName, aliases, tokenPlanUrl);
  const fetchQuota = async ({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: MiniMaxQuotaOptions = {}) => {
    const key = reader.token(reader.entryOf(await readAuth()));
    if (!key) return normalize(providerId, providerName);
    const reads = [];
    for (const url of [tokenPlanUrl, codingPlanUrl]) {
      try {
        const response = await fetchImpl(url, {
          method: 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        });
        const payload = response.ok ? await response.json() : null;
        reads.push({ status: response.status, body: JSON.stringify(payload) });
        if (usable(payload, miniMaxStatusError)) break;
      } catch { reads.push(null); }
    }
    const result = normalize('minimax-coding-plan', providerName, ...reads);
    return { ...result, providerId };
  };
  return { providerId, providerName, isConfigured: reader.isConfigured, fetchQuota };
}
