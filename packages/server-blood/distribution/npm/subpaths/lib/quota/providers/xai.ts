import { z } from 'zod';
import { binding } from '../../../native.js';
import { localTimes } from '../../../quota-reader.js';
import { readOpenCodeCredentials, type LegacyAuthFile } from '../../opencode/auth.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { buildResult } from '../utils/index.js';
import type { QuotaResult } from '../utils/contracts.js';
import type { XaiQuotaDependencies } from '../../../../contracts/lib/quota/providers/xai.js';

export const providerId = 'xai';
export const providerName = 'xAI';
const jwt = z.object({ exp: z.coerce.number() });
function expiry(token: string) {
  try { return jwt.parse(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())).exp; }
  catch { return null; }
}
type Auth = LegacyAuthFile | null | undefined;
const oauth = binding<{
  (auth: Auth): LegacyAuthFile[string] | null;
  (auth: Auth, now: number, decode: typeof expiry): string | null;
}>('quota.oauth');
const parse = binding<(status: number, header: string | null, bytes: Uint8Array, now: number) => QuotaResult>('quota.xai');
export const isConfigured = (auth: Auth) => Boolean(oauth(auth));
const failure = (error: string, configured = true) => buildResult({ providerId, providerName, configured, ok: false, error });
export async function fetchQuota({ readAuth = readOpenCodeCredentials, fetchImpl = fetchWithOutboundProxy }: XaiQuotaDependencies = {}) {
  let auth;
  try { auth = await readAuth(); }
  catch { return failure('Failed to read xAI OAuth credentials'); }
  if (!isConfigured(auth)) return failure('Not configured', false);
  try {
    const token = oauth(auth, Date.now(), expiry);
    if (!token) return failure('xAI access token expired — send a Grok message or re-authorize');
    const response = await fetchImpl('https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig', {
      method: 'POST', signal: AbortSignal.timeout(15000), body: new Uint8Array(5),
      headers: { Authorization: `Bearer ${token}`, Origin: 'https://grok.com', Referer: 'https://grok.com/?_s=usage',
        Accept: '*/*', 'Content-Type': 'application/grpc-web+proto', 'x-grpc-web': '1',
        'x-user-agent': 'connect-es/2.1.1', 'User-Agent': 'OpenChamber' },
    });
    const header = response.headers.get('grpc-status');
    const bytes = response.ok && (header === null || /^0+$/.test(header.trim())) ?
      new Uint8Array(await response.arrayBuffer()) : new Uint8Array();
    const result = parse(response.status, header, bytes, Date.now());
    if (result.usage) localTimes(result.usage.windows);
    return buildResult(result);
  } catch (error) { return failure(error instanceof Error ? error.message : 'Request failed'); }
}
