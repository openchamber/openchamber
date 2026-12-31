import { createHash } from 'node:crypto';
import { binding } from '../../../native.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import type { readTeamQuotaAfterFailure as Read } from '../../../../contracts/lib/quota/providers/zhipuai-team-quota.js';
import type { QuotaEnvelope } from '../../../../contracts/lib/quota/providers/zhipuai-windows.js';

type Headers = Record<string, string>;
type ScopeCache = { expires?: number; key?: string; scope?: Headers | null };
type Result = Awaited<ReturnType<typeof Read>>;
const scope = binding<(state: ScopeCache, key: string, time: number, save?: Headers | null) => Headers | null | undefined>('quota.scope');
const team = binding<{
  (mode: 'wanted', payload: Parameters<typeof Read>[1]): boolean;
  (mode: 'projects', payload: QuotaEnvelope | null): Headers[] | null;
  (mode: 'usage', payload: QuotaEnvelope | null, time: number, offset: number): Result | null;
}>('quota.team');
const cache: ScopeCache = {};
export const readTeamQuotaAfterFailure: typeof Read = async (apiKey, payload, failure) => {
  const failed = { ok: false, error: failure };
  if (!team('wanted', payload)) return failed;
  const fetchData = async (path: string, headers?: Headers) => {
    const response = await fetchWithOutboundProxy(`https://open.bigmodel.cn/api/${path}`, {
      method: 'GET', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...headers },
    });
    return response.ok ? response.json() : null;
  };
  try {
    const key = createHash('sha256').update(apiKey).digest('hex');
    let headers = scope(cache, key, Date.now());
    const discovering = headers === undefined;
    if (discovering) {
      const candidates = team('projects', await fetchData('biz/customer/getCustomerInfo'));
      if (!candidates) return failed;
      if (candidates.length > 1) return { ok: false, error: `${failure} (this key has several team projects)` };
      headers = candidates[0] ?? null;
    }
    const time = Date.now();
    const result = headers && team('usage', await fetchData('monitor/usage/quota/limit?type=2', headers),
      Date.now(), -new Date().getTimezoneOffset());
    if (discovering && (!headers || result)) scope(cache, key, time, headers);
    return result ?? failed;
  } catch { return failed; }
};
