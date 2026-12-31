import { binding } from './native.js';
import { fetchWithOutboundProxy } from './lib/outbound-proxy.js';
import { readOpenCodeCredentials } from './lib/opencode/auth.js';
import { buildResult, formatResetTime, getAuthEntry, normalizeAuthEntry, requestFailureMessage } from './lib/quota/utils/index.js';
import { asAuthFields } from './lib/quota/providers/fields.js';
import { isString } from './lib/shared/object-guards.js';
import type { AuthFields } from './lib/quota/providers/fields.js';
import type { LegacyAuthFile } from './lib/opencode/auth.js';
import type { readConfig } from './lib/opencode/config-files.js';
import type { QuotaResult, ProviderUsage } from './lib/quota/utils/contracts.js';
import type { ExeDevCredential, ZenmuxCredential } from './lib/quota/credentials/contracts.js';

type Read = { status: number; body?: string } | null;
type ReadAuth = () => LegacyAuthFile | Promise<LegacyAuthFile>;
type Entry = AuthFields | ExeDevCredential | ZenmuxCredential | null | undefined;
const key = binding<(id: string, entry: Entry, probe: boolean) => string | null | undefined>('quota.key');
const request = binding<(id: string, key: string, entry: Entry, config?: typeof readConfig) => RequestInit>('quota.request');
const result = binding<(id: string, name: string, now: number, offset: number, reads: Read[]) => QuotaResult>('quota.result');

export function localTimes<T extends ProviderUsage['windows']>(windows: T) {
  for (const window of Object.values(windows)) {
    if (window.resetAt == null) continue;
    window.resetAfterFormatted = window.resetAtFormatted = formatResetTime(window.resetAt);
  }
  return windows;
}

export function normalize(id: string, name: string, ...reads: Read[]) {
  const now = Date.now();
  const row = result(id, name, now, -new Date(now).getTimezoneOffset(), reads);
  if (row.usage) {
    localTimes(row.usage.windows);
    for (const model of Object.values(row.usage.models ?? {})) localTimes(model.windows);
  }
  return buildResult(row);
}

export function quotaReader(providerId: string, providerName: string, aliases: string[], url: string | (() => string)) {
  const entryOf = (auth: LegacyAuthFile) => asAuthFields(normalizeAuthEntry(getAuthEntry(auth, aliases)));
  const configured = (entry: Entry) => Boolean(key(providerId, entry, true));
  const isConfigured = (auth: LegacyAuthFile) => configured(entryOf(auth));
  const read = async (entry: Entry, fetchImpl = fetchWithOutboundProxy, config?: typeof readConfig) => {
    const token = key(providerId, entry, false);
    if (!token) return normalize(providerId, providerName);
    const init = request(providerId, token, entry, config);
    try {
      const response = await fetchImpl(isString(url) ? url : url(), init);
      const body = response.ok ? JSON.stringify(await response.json()) : undefined;
      return normalize(providerId, providerName, { status: response.status, body });
    } catch (error) {
      return buildResult({ providerId, providerName, ok: false, configured: true,
        error: init.signal ? requestFailureMessage(error, init.signal) : error instanceof Error ? error.message : 'Request failed' });
    }
  };
  const fetchAuth = async (readAuth: ReadAuth = readOpenCodeCredentials, fetchImpl?: typeof fetch, config?: typeof readConfig) =>
    read(entryOf(await readAuth()), fetchImpl, config);
  return { isConfigured, configured, fetchAuth, read, entryOf, token: (entry: Entry) => key(providerId, entry, false) };
}

export { request };
