import { z } from 'zod';
import { binding } from '../../../native.js';
import { localTimes } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { deleteLegacyOpenCodeGoCredential } from '../credentials/store.js';
import { readConsoleBudgets, withConsoleBudgets } from '../console-budgets.js';
import { buildResult, formatMoney, normalizeAuthEntry, toNumber, toUsageWindow } from '../utils/index.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type * as Api from '../../../../contracts/lib/quota/providers/opencode-go.js';

export const providerId = 'opencode-go';
export const providerName = 'OpenCode Go';
type Windows = ReturnType<typeof Api.parseOpenCodeGoUsage>;
type Key = { key: string; label: string | null; consoleKey: boolean };
type Auth = { login?: Api.ConsoleGoCredential & { label: string | null }; consoleKey?: Key; apiKey?: Key };
const select = binding<(auth: LegacyAuthFile, entry: typeof normalizeAuthEntry, number: typeof toNumber) => Auth>('quota.goAuth');
const balance = binding<(value: Parameters<typeof Api.parseConsoleBillingBalance>[0], number: typeof toNumber) => number | null>('quota.goBalance');
const expired = binding<(expiry: number | null, now: number, fail: boolean) => boolean>('quota.goExpired');
const next = binding<(source: keyof Auth, message: string | null, fallback?: Key) => boolean>('quota.goNext');
const parse = binding<{
  (mode: 'probe', data: Parameters<typeof Api.parseConsoleGoUsage>[0], status: number, now: number, offset: number): Windows | null;
  (mode: string, data: Parameters<typeof Api.parseOpenCodeGoUsage>[0], status: number, now: number, offset: number): Windows;
}>('quota.go');
const offset = () => -new Date().getTimezoneOffset();
export const parseConsoleBillingBalance: typeof Api.parseConsoleBillingBalance = z.unknown().transform(data => balance(data, toNumber)).parse;
export const parseOpenCodeGoUsage: typeof Api.parseOpenCodeGoUsage = z.unknown().transform(data => localTimes(parse('usage', data, 200, Date.now(), offset()))).parse;
export const parseConsoleGoUsage: typeof Api.parseConsoleGoUsage = z.unknown().transform(data => localTimes(parse('meters', data, 200, Date.now(), offset()))).parse;
export const isConfigured = (auth: LegacyAuthFile) => Object.keys(select(auth, normalizeAuthEntry, toNumber)).length > 0;

function request(fetchImpl: typeof fetch, api: 'billing' | 'go', token: string, orgID?: string) {
  const auth = { Accept: 'application/json', Authorization: `Bearer ${token}` };
  const headers = { ...(orgID === undefined ? auth : { ...auth, 'x-org-id': orgID }), 'User-Agent': 'OpenChamber quota provider' };
  return fetchImpl(`https://opencode.ai/console/api/${api}/status`, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
}
export const fetchConsoleBillingBalance: typeof Api.fetchConsoleBillingBalance = async ({ access, orgID }, fetchImpl = fetch) => {
  try {
    const response = await request(fetchImpl, 'billing', access, orgID);
    return response.ok ? parseConsoleBillingBalance(await response.json()) : null;
  } catch { return null; }
};
export const fetchConsoleGoUsage: typeof Api.fetchConsoleGoUsage = async ({ access, orgID, expires }, fetchImpl = fetch) => {
  expired(expires, Date.now(), true);
  const response = await request(fetchImpl, 'go', access, orgID);
  const data = response.ok ? await response.json().catch(() => null) : null;
  return localTimes(parse('oauth', data, response.status, Date.now(), offset()));
};
export const fetchOpenCodeGoUsage: typeof Api.fetchOpenCodeGoUsage = async (key, fetchImpl = fetch, { consoleKey = false } = {}) => {
  const response = await fetchImpl('https://opencode.ai/zen/go/v1/usage', {
    headers: { Accept: 'application/json', Authorization: `Bearer ${key}`, 'x-opencode-session': 'openchamber-usage',
      'User-Agent': 'OpenChamber quota provider' }, signal: AbortSignal.timeout(15000),
  });
  const data = response.ok || response.status === 401 ? await response.json().catch(() => null) : null;
  return localTimes(parse(consoleKey ? 'consoleKey' : 'apiKey', data, response.status, Date.now(), offset()));
};

async function keyUsage(credential: Key, fetchImpl: typeof fetch) {
  const { key, consoleKey } = credential;
  try {
    const response = await request(fetchImpl, 'go', key);
    const windows = response.ok && parse('probe', await response.json(), response.status, Date.now(), offset());
    if (windows) return localTimes(windows);
  } catch { return fetchOpenCodeGoUsage(key, fetchImpl, { consoleKey }); }
  return fetchOpenCodeGoUsage(key, fetchImpl, { consoleKey });
}

async function read({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: Api.OpenCodeGoQuotaDependencies) {
  const info = { providerId, providerName };
  const success = (windows: Windows, accountLabel: string | null) =>
    buildResult({ ...info, ok: true, configured: true, usage: { windows }, accountLabel });
  try {
    deleteLegacyOpenCodeGoCredential();
    const { login, consoleKey, apiKey } = select(await readAuth(), normalizeAuthEntry, toNumber);
    let loginError;
    if (login || consoleKey) {
      try {
        if (login) {
          const pending = expired(login.expires, Date.now(), false) ? null : fetchConsoleBillingBalance(login, fetchImpl);
          const windows = await fetchConsoleGoUsage(login, fetchImpl);
          const credit = await pending;
          if (credit !== null) windows.credits_balance = toUsageWindow({
            usedPercent: null, windowSeconds: null, resetAt: null, valueLabel: `$${formatMoney(credit)}`,
          });
          return success(windows, login.label);
        }
        if (consoleKey) return success(await keyUsage(consoleKey, fetchImpl), consoleKey.label);
      } catch (error) {
        if (!next(login ? 'login' : 'consoleKey', error instanceof Error ? error.message : null, apiKey)) throw error;
        if (login) loginError = error;
      }
    }
    if (!apiKey) return buildResult({ ...info, configured: false, ok: false, error: 'Not configured' });
    try { return success(await keyUsage(apiKey, fetchImpl), apiKey.label); }
    catch (error) {
      if (loginError && next('apiKey', error instanceof Error ? error.message : null)) throw loginError;
      throw error;
    }
  } catch (error) {
    return buildResult({ ...info, configured: true, ok: false, error: error instanceof Error ? error.message : 'Request failed' });
  }
}
export async function fetchQuota({ readBudgets = readConsoleBudgets, ...options }: Api.OpenCodeGoQuotaDependencies = {}) {
  const [result, budgets] = await Promise.all([read(options), readBudgets()]);
  return withConsoleBudgets(result, budgets);
}
