import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { readOpenCodeCredentials, type LegacyAuthFile } from '../../opencode/auth.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { buildResult, getAuthEntry, normalizeAuthEntry } from '../utils/index.js';
import { asAuthFields } from './fields.js';

export const providerId = 'github-copilot';
export const providerName = 'GitHub Copilot';
export const providerIdAddon = 'github-copilot-addon';
export const providerNameAddon = 'GitHub Copilot Add-on';
const host = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const entry = (auth: LegacyAuthFile) => asAuthFields(normalizeAuthEntry(getAuthEntry(auth, [providerId, 'copilot'])));
const login = binding<{
  (value: ReturnType<typeof entry>): boolean;
  (value: ReturnType<typeof entry>, url: typeof URL, host: RegExp): { url: string; authorization: string } | null;
}>('quota.copilot');
export const isConfigured = (auth: LegacyAuthFile) => login(entry(auth));
async function read(id: string, name: string) {
  const value = entry(await readOpenCodeCredentials());
  try {
    const access = login(value, URL, host);
    if (!access) return normalize(id, name);
    const response = await fetchWithOutboundProxy(access.url, { method: 'GET', headers: {
      Authorization: access.authorization, Accept: 'application/json', 'Editor-Version': 'vscode/1.96.2',
      'X-Github-Api-Version': '2025-04-01',
    } });
    return normalize(id, name, { status: response.status, body: response.ok ? JSON.stringify(await response.json()) : undefined });
  } catch (error) {
    return buildResult({ providerId: id, providerName: name, ok: false, configured: true,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
export const fetchQuota = () => read(providerId, providerName);
export const fetchQuotaAddon = () => read(providerIdAddon, providerNameAddon);
