import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../../../native.js';
import { fetchWithOutboundProxy } from '../../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../../opencode/auth.js';
import { QuotaRouteError } from '../../route-error.js';
import { activeCooldown, startCooldown } from '../../utils/cooldown.js';
import { claudeAccountMarkerOf } from '../../utils/account-marker.js';
import { CLAUDE_COOLDOWN, forgetClaudeUsage } from './index.js';
import { CLAUDE_ACCESS_EXPIRED_ERROR, CLAUDE_SESSION_EXPIRED_ERROR, claudeAccessState,
  findClaudeCredential, isClaudeConnected, readClaudeCredentialContext, type ClaudeCredential } from './auth.js';
import { CLAUDE_CODE_USER_AGENT, CLAUDE_LIMIT_RESETS_URL, claudeGrantToSpendOf, claudeLimitResetsOf,
  claudeUsagePayloadOf, resetClaudeClientVersionWarning, warnWhenClaudeRefusesClientVersion } from './limit-resets.js';
import type { UsageLimitReset, JsonValue } from '../../utils/contracts.js';

type List = { account: string; limitResets: UsageLimitReset[] };
type Claim = { key: string; requestId: string; until?: number; repeated: boolean };
const claims = new Map<string, Claim>();
let last: List | null = null;
const check = binding<(error: typeof QuotaRouteError, marker: string, account: string, name: string) => void>('quota.claimAccount');
const kept = binding<(list: List | null, marker: string, now: number) => List | null>('quota.claimList');
const claim = binding<(claims: Map<string, Claim>, key: string, now: number, uuid: typeof randomUUID) => Claim>('quota.claimRequest');
const decide = binding<(error: typeof QuotaRouteError, claims: Map<string, Claim>, request: Claim, status: number,
  payload: JsonValue, now: number, expired: string) => void>('quota.claudeDecision');
const profileSchema = z.object({ organization: z.object({ uuid: z.uuid() }),
  account: z.object({ uuid: z.string() }).optional().catch(undefined) });
const failed = (message: string) => new QuotaRouteError(502, 'RESET_FAILED', message);
const throttled = 'Anthropic is rate limiting requests. Try again in a few minutes.';
export function resetClaudeLimitResetClaims() {
  claims.clear();
  last = null;
  resetClaudeClientVersionWarning();
}
async function current() {
  const auth = await readOpenCodeCredentials();
  const context = readClaudeCredentialContext();
  const login = isClaudeConnected(auth) && !context.error ? findClaudeCredential(auth, context) : null;
  if (!login) throw new QuotaRouteError(400, 'NOT_CONFIGURED', 'Not configured');
  const access = claudeAccessState(login);
  if (access !== 'valid') throw failed(access === 'renewable' ? CLAUDE_ACCESS_EXPIRED_ERROR : CLAUDE_SESSION_EXPIRED_ERROR);
  return login;
}
const send = (url: string, login: ClaudeCredential, body?: string) => fetchWithOutboundProxy(url, {
  method: body === undefined ? 'GET' : 'POST', redirect: 'error', body,
  headers: { Authorization: `Bearer ${login.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20',
    'Content-Type': 'application/json', 'User-Agent': CLAUDE_CODE_USER_AGENT },
  signal: AbortSignal.timeout(body === undefined ? 10000 : 25000),
});
function answer(response: Response, action: string) {
  if (response.status === 401 || response.status === 403) throw failed(CLAUDE_SESSION_EXPIRED_ERROR);
  if (response.status === 429) throw failed(throttled);
  if (!response.ok) throw failed(`${action}: API error ${response.status}`);
  return response.json();
}
export async function listClaudeLimitResets() {
  const login = await current();
  const account = claudeAccountMarkerOf(login);
  const response = activeCooldown('claude', login.accessToken) ? null : await send(CLAUDE_LIMIT_RESETS_URL, login);
  if (response?.status === 429) startCooldown('claude', login.accessToken, response, CLAUDE_COOLDOWN);
  if (!response || response.status === 429) {
    const prior = kept(last, account, Date.now());
    if (!prior) throw failed(throttled);
    return prior;
  }
  const payload = claudeUsagePayloadOf(await answer(response, 'Reading the resets'));
  warnWhenClaudeRefusesClientVersion(payload);
  last = { limitResets: claudeLimitResetsOf(payload, Date.now()), account };
  return last;
}
export async function claimClaudeLimitReset(target: { kind: UsageLimitReset['kind']; model?: string; account: string }) {
  const login = await current();
  check(QuotaRouteError, claudeAccountMarkerOf(login), target.account, 'Claude');
  const usage = claudeUsagePayloadOf(await answer(await send(CLAUDE_LIMIT_RESETS_URL, login), 'Reading the resets'));
  const grant = claudeGrantToSpendOf(usage, target, Date.now());
  if (grant === null) throw new QuotaRouteError(409, 'RESET_REFUSED', 'No reset of this kind can be used right now. Refresh usage and try again.');
  const profile = profileSchema.safeParse(await answer(await send('https://api.anthropic.com/api/oauth/profile', login), 'Reading the account'));
  if (!profile.success) throw failed('Unexpected account answer from Anthropic');
  const organization = profile.data.organization.uuid;
  const request = claim(claims, [profile.data.account?.uuid ?? '', organization, grant].join('\0'), Date.now(), randomUUID);
  let response;
  try {
    response = await send(`https://api.anthropic.com/api/organizations/${organization}/reset_rate_limits`, login,
      JSON.stringify({ program: 'cedar_ember', grant_id: grant, request_id: request.requestId }));
  } catch (error) { console.error('The Claude limit reset claim got no answer:', error); }
  finally {
    forgetClaudeUsage();
    last = null;
  }
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  decide(QuotaRouteError, claims, request, response?.status ?? 0, payload, Date.now(), CLAUDE_SESSION_EXPIRED_ERROR);
}
