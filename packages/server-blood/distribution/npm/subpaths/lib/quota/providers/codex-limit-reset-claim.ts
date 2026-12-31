import { randomUUID } from 'node:crypto';
import { binding } from '../../../native.js';
import { cliAllowed, codexHeaders, usageRequest, type Login } from '../../../quota-account.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { QuotaRouteError } from '../route-error.js';
import { codexAccountMarkerOf } from '../utils/account-marker.js';
import { readCodexCliLogin } from './codex-cli.js';
import { codexAccessToken, codexCredentialEntry } from './codex-credential.js';
import { CODEX_RESET_CREDITS_TIMEOUT_MS, CODEX_RESET_CREDITS_URL, codexLimitResetFieldsOf, codexLimitResetsOf } from './codex-limit-resets.js';
import type { JsonValue } from '../utils/contracts.js';

const check = binding<(error: typeof QuotaRouteError, marker: string, account: string, name: string) => void>('quota.claimAccount');
const decide = binding<(error: typeof QuotaRouteError, status: number, reply: JsonValue) => void>('quota.codexDecision');
async function current() {
  const entry = codexCredentialEntry(await readOpenCodeCredentials());
  const accessToken = codexAccessToken(entry);
  if (!accessToken) throw new QuotaRouteError(400, 'NOT_CONFIGURED', 'Not configured');
  const read = async (login: Login) => {
    const response = await usageRequest('codex', login, AbortSignal.timeout(10000));
    const data = response.ok || response.status === 401 ? await response.json().catch(() => null) : null;
    return { login, response, data };
  };
  const stored = await read({ accessToken, accountId: entry?.accountId });
  if (stored.response.ok) return stored;
  const status = stored.response.status;
  if (status === 401 && cliAllowed(stored.data, false)) {
    const login = readCodexCliLogin();
    if (login) {
      const local = await read(login);
      if (local.response.ok) return local;
    }
  }
  throw new QuotaRouteError(502, 'RESET_FAILED', status === 401
    ? 'OpenAI refused this sign-in. Sign in to Codex again.' : `Reading the resets: API error ${status}`);
}
export async function listCodexLimitResets() {
  const { login, data } = await current();
  const limitResets = await codexLimitResetsOf(codexLimitResetFieldsOf(data), async () => {
    const response = await fetchWithOutboundProxy(CODEX_RESET_CREDITS_URL, { method: 'GET', redirect: 'error',
      headers: codexHeaders(login), signal: AbortSignal.timeout(CODEX_RESET_CREDITS_TIMEOUT_MS) });
    return response.ok ? codexLimitResetFieldsOf(await response.json()) : null;
  });
  return { limitResets, account: codexAccountMarkerOf(login) };
}
export async function claimCodexLimitReset(account: string) {
  const { login } = await current();
  check(QuotaRouteError, codexAccountMarkerOf(login), account, 'Codex');
  let response;
  try {
    response = await fetchWithOutboundProxy(`${CODEX_RESET_CREDITS_URL}/consume`, {
      method: 'POST', redirect: 'error', headers: codexHeaders(login), signal: AbortSignal.timeout(25000),
      body: JSON.stringify({ redeem_request_id: randomUUID() }),
    });
  } catch (error) { console.error('The Codex limit reset request got no answer:', error); }
  decide(QuotaRouteError, response?.status ?? 0, response?.ok ? await response.json().catch(() => null) : null);
}
