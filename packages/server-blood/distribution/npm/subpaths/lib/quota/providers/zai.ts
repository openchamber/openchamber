import { randomUUID } from 'node:crypto';
import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { getAuthEntry, normalizeAuthEntry, buildResult } from '../utils/index.js';
import { asAuthFields } from './fields.js';
import { envelopeError } from './zhipuai-windows.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { useZaiGiftReset as Reset } from '../../../../contracts/lib/quota/providers/zai.js';

export const providerId = 'zai-coding-plan';
export const providerName = 'z.ai';
export const aliases = [providerId, 'zai', 'z.ai'];
export const giftResetTypes = ['FIVE_HOUR', 'WEEK'];
const entry = (auth: LegacyAuthFile) => asAuthFields(normalizeAuthEntry(getAuthEntry(auth, aliases)));
export const isConfigured = (auth: LegacyAuthFile) => {
  const login = entry(auth);
  return Boolean(login?.key || login?.token);
};
async function key() {
  const login = entry(await readOpenCodeCredentials());
  const value = login?.key ?? login?.token;
  return value ? String(value) : null;
}
const request = binding<(input: Parameters<typeof Reset>[0], types: string[], uuid: typeof randomUUID) => string>('quota.gift');
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
export const useZaiGiftReset: typeof Reset = async input => {
  const token = await key();
  if (!token) throw new Error('Not configured');
  const response = await fetchWithOutboundProxy('https://api.z.ai/api/biz/customer-package-reset/use', {
    method: 'POST', headers: headers(token), body: request(input, giftResetTypes, randomUUID),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) throw new Error(String(payload?.msg || `API error: ${response.status}`));
  return true;
};
export async function fetchQuota() {
  const token = await key();
  if (!token) return normalize(providerId, providerName);
  const get = async (path: string) => {
    const response = await fetchWithOutboundProxy(`https://api.z.ai/api/${path}`, { method: 'GET', headers: headers(token) });
    return { status: response.status, payload: response.ok ? await response.json() : null };
  };
  try {
    const { status, payload } = await get('monitor/usage/quota/limit');
    const main = { status, body: JSON.stringify(payload) };
    if (status < 200 || status >= 300 || envelopeError(payload)) return normalize(providerId, providerName, main);
    const gift = await get('biz/customer-package-reset/list?targetType=PERSONAL').catch(() => null);
    return normalize(providerId, providerName, main, gift && { status: gift.status, body: JSON.stringify(gift.payload) });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
