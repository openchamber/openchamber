import { randomUUID } from 'crypto';
import { z } from 'zod';

import { fetchWithOutboundProxy } from '../../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../../opencode/auth.js';
import { QuotaRouteError } from '../../route-error.js';
import type { UsageLimitReset } from '../../utils/contracts.js';
import { CLAUDE_ACCESS_EXPIRED_ERROR, CLAUDE_SESSION_EXPIRED_ERROR, claudeAccessState, findClaudeCredential, isClaudeConnected, readClaudeCredentialContext } from './auth.js';
import type { ClaudeCredential } from './auth.js';
import { CLAUDE_COOLDOWN, forgetClaudeUsage } from './index.js';
import { activeCooldown, startCooldown } from '../../utils/cooldown.js';
import { claudeAccountMarkerOf } from '../../utils/account-marker.js';
import { CLAUDE_CODE_USER_AGENT, CLAUDE_LIMIT_RESETS_URL, claudeGrantToSpendOf, claudeLimitResetsOf, claudeUsagePayloadOf, resetClaudeClientVersionWarning, warnWhenClaudeRefusesClientVersion } from './limit-resets.js';

const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';
const READ_TIMEOUT_MS = 10_000;
const CLAIM_TIMEOUT_MS = 25_000;
const UNSETTLED_CLAIM_MS = 10 * 60_000;

const profileSchema = z.object({
  organization: z.object({ uuid: z.uuid() }),
  account: z.object({ uuid: z.string() }).optional().catch(undefined),
});
const claimSchema = z.object({
  result: z.enum(['reset', 'already_used', 'not_limited', 'cooldown', 'ineligible', 'unavailable']),
  reason: z.string().nullish().catch(null),
});

const REFUSALS = {
  already_used: 'Anthropic says this reset was already used.',
  not_limited: 'Anthropic allows this reset only after a limit is reached.',
  cooldown: 'Anthropic is not accepting another reset yet. Try again later.',
};

const refused = (message: string) => new QuotaRouteError(409, 'RESET_REFUSED', message);
const failed = (message: string) => new QuotaRouteError(502, 'RESET_FAILED', message);
const unconfirmed = (detail: string) => new QuotaRouteError(502, 'RESET_UNCONFIRMED', `Anthropic could not confirm the reset${detail}. Refresh usage to see whether it was used.`);

const RATE_LIMITED_ERROR = 'Anthropic is rate limiting requests. Try again in a few minutes.';
const unsettledClaims = new Map<string, { requestId: string; until: number }>();
let lastList: { limitResets: UsageLimitReset[]; account: string } | null = null;

export const resetClaudeLimitResetClaims = () => {
  unsettledClaims.clear();
  lastList = null;
  resetClaudeClientVersionWarning();
};

const request = (url: string, credential: ClaudeCredential, timeoutMs: number, body?: string) => fetchWithOutboundProxy(url, {
  method: body === undefined ? 'GET' : 'POST',
  redirect: 'error',
  headers: {
    Authorization: `Bearer ${credential.accessToken}`,
    'anthropic-beta': 'oauth-2025-04-20',
    'Content-Type': 'application/json',
    'User-Agent': CLAUDE_CODE_USER_AGENT
  },
  body,
  signal: AbortSignal.timeout(timeoutMs)
});

const answered = async (response: Response, what: string) => {
  if (response.status === 401 || response.status === 403) throw failed(CLAUDE_SESSION_EXPIRED_ERROR);
  if (response.status === 429) throw failed(RATE_LIMITED_ERROR);
  if (!response.ok) throw failed(`${what}: API error ${response.status}`);
  return response.json();
};

const currentCredential = async () => {
  const auth = await readOpenCodeCredentials();
  const context = readClaudeCredentialContext();
  const credential = isClaudeConnected(auth) && !context.error ? findClaudeCredential(auth, context) : null;
  if (!credential) throw new QuotaRouteError(400, 'NOT_CONFIGURED', 'Not configured');
  const access = claudeAccessState(credential);
  if (access !== 'valid') throw failed(access === 'renewable' ? CLAUDE_ACCESS_EXPIRED_ERROR : CLAUDE_SESSION_EXPIRED_ERROR);
  return credential;
};

const credentialShownAs = async (account: string) => {
  const credential = await currentCredential();
  if (claudeAccountMarkerOf(credential) !== account) throw refused('The Claude sign-in changed since usage was read. Refresh usage and try again.');
  return credential;
};

const readResetsPayload = async (credential: ClaudeCredential) =>
  claudeUsagePayloadOf(await answered(await request(CLAUDE_LIMIT_RESETS_URL, credential, READ_TIMEOUT_MS), 'Reading the resets'));

const lastListOf = (account: string) => {
  if (lastList?.account !== account) return null;
  const now = Date.now();
  return { ...lastList, limitResets: lastList.limitResets.filter(({ expiresAt }) => expiresAt === null || expiresAt > now) };
};

export const listClaudeLimitResets = async () => {
  const credential = await currentCredential();
  const account = claudeAccountMarkerOf(credential);
  if (activeCooldown('claude', credential.accessToken)) {
    const kept = lastListOf(account);
    if (!kept) throw failed(RATE_LIMITED_ERROR);
    return kept;
  }
  const response = await request(CLAUDE_LIMIT_RESETS_URL, credential, READ_TIMEOUT_MS);
  if (response.status === 429) {
    startCooldown('claude', credential.accessToken, response, CLAUDE_COOLDOWN);
    const kept = lastListOf(account);
    if (kept) return kept;
  }
  const payload = claudeUsagePayloadOf(await answered(response, 'Reading the resets'));
  warnWhenClaudeRefusesClientVersion(payload);
  lastList = { limitResets: claudeLimitResetsOf(payload, Date.now()), account };
  return lastList;
};

export const claimClaudeLimitReset = async (target: { kind: UsageLimitReset['kind']; model?: string | undefined; account: string }) => {
  const credential = await credentialShownAs(target.account);

  const usage = await readResetsPayload(credential);
  const grantId = claudeGrantToSpendOf(usage, target.model === undefined ? { kind: target.kind } : { kind: target.kind, model: target.model }, Date.now());
  if (grantId === null) throw refused('No reset of this kind can be used right now. Refresh usage and try again.');

  const profile = profileSchema.safeParse(await answered(await request(PROFILE_URL, credential, READ_TIMEOUT_MS), 'Reading the account'));
  if (!profile.success) throw failed('Unexpected account answer from Anthropic');

  const organization = profile.data.organization.uuid;
  const claimKey = [profile.data.account?.uuid ?? '', organization, grantId].join('\0');
  const held = unsettledClaims.get(claimKey);
  const repeated = held !== undefined && held.until > Date.now();
  const requestId = repeated ? held.requestId : randomUUID();
  const claimUrl = `https://api.anthropic.com/api/organizations/${organization}/reset_rate_limits`;
  const body = JSON.stringify({ program: 'cedar_ember', grant_id: grantId, request_id: requestId });
  let response = null;
  try {
    response = await request(claimUrl, credential, CLAIM_TIMEOUT_MS, body);
  } catch (error) {
    console.error('The Claude limit reset claim got no answer:', error);
  } finally {
    forgetClaudeUsage();
    lastList = null;
  }
  if (repeated && response?.status === 429) throw unconfirmed(' (rate limited)');
  if (response && [401, 403, 429].includes(response.status)) await answered(response, 'Using the reset');

  const claim = response?.ok ? claimSchema.safeParse(await response.json().catch(() => null)) : null;
  if (!claim?.success || claim.data.result === 'unavailable') {
    unsettledClaims.set(claimKey, { requestId, until: repeated ? held.until : Date.now() + UNSETTLED_CLAIM_MS });
    const said = claim?.success ? claim.data.reason : response === null ? 'no answer' : response.ok ? null : `API error ${response.status}`;
    throw unconfirmed(said ? ` (${said})` : '');
  }

  const result = claim.data.result;
  const reason = claim.data.reason;
  if (!repeated || result !== 'cooldown') unsettledClaims.delete(claimKey);
  if (result === 'reset' || (result === 'already_used' && repeated)) return;
  if (repeated) throw unconfirmed(` (${reason ?? result})`);
  if (result === 'ineligible') throw refused(`Anthropic refused the reset${reason ? ` (${reason})` : ''}.`);
  throw refused(REFUSALS[result]);
};
