import { fetchWithOutboundProxy } from '../../../outbound-proxy.js';

import { createHash } from 'crypto';
import { z } from 'zod';

import { buildResult, reportedNumber } from '../../utils/index.js';
import type { ProviderUsage, QuotaResult } from '../../utils/contracts.js';
import { readOpenCodeCredentials } from '../../../opencode/auth.js';
import { activeCooldown, clearCooldowns, startCooldown } from '../../utils/cooldown.js';
import type { LegacyAuthFile } from '../../../opencode/auth.js';
import { CLAUDE_ACCESS_EXPIRED_ERROR, CLAUDE_HOME_UNREADABLE_ERROR, CLAUDE_SESSION_EXPIRED_ERROR, claudeAccessState, claudeAccountSource, claudeLoginExpiry, findClaudeCredential, isClaudeConnected, readClaudeCredentialContext } from './auth.js';
import type { ClaudeCredential, ClaudeCredentialContext } from './auth.js';
import { toClaudeUsage } from './transforms.js';

export const providerId = 'claude';
export const providerName = 'Claude';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const OAUTH_BETA_HEADER = 'oauth-2025-04-20';
export const CLAUDE_COOLDOWN = { fallbackMs: 5 * 60 * 1000, maxMs: 60 * 60 * 1000 };
const RATE_LIMITED_ERROR = 'Rate limited. Retrying soon.';
const REQUEST_TIMEOUT_MS = 15_000;
const USAGE_DENIED_ERROR = 'Anthropic does not let this Claude token read usage. A token from `claude setup-token` cannot; a Claude Code sign-in (`/login`) can.';
const ACCOUNT_CHANGED_ERROR = 'Claude usage account changed. Refresh usage again.';

let cachedUsage: { fingerprint: string; usage: ProviderUsage; planLabel: string | null; fetchedAt: number } | null = null;
type PendingFetch = { context: ClaudeCredentialContext; promise: Promise<QuotaResult> };
let pendingFetch: PendingFetch | null = null;

const fingerprintOf = (credential: ClaudeCredential) =>
  createHash('sha256').update(`${credential.accessToken}\0${credential.refreshToken ?? ''}`).digest('hex');

const accountOf = (credential: ClaudeCredential) => ({ accountLabel: credential.accountLabel ?? null, ...claudeAccountSource(credential) });

const cachedResultFor = (fingerprint: string, credential: ClaudeCredential) => {
  if (!cachedUsage || cachedUsage.fingerprint !== fingerprint) return null;
  const result = buildResult({
    providerId,
    providerName,
    ok: true,
    configured: true,
    usage: cachedUsage.usage,
    planLabel: credential.planLabel ?? cachedUsage.planLabel,
    ...accountOf(credential),
  });
  return { ...result, fetchedAt: cachedUsage.fetchedAt };
};

const failure = (error: string, { configured = true } = {}) =>
  buildResult({ providerId, providerName, ok: false, configured, error });

const loginExpired = (credential: ClaudeCredential, context: ClaudeCredentialContext) => ({ ...failure(CLAUDE_SESSION_EXPIRED_ERROR), ...claudeLoginExpiry(credential, context) });

const accessExpired = (fingerprint: string, credential: ClaudeCredential) => {
  const kept = cachedUsage?.fingerprint === fingerprint ? cachedUsage : null;
  const result = buildResult({
    providerId, providerName, ok: false, configured: true, error: CLAUDE_ACCESS_EXPIRED_ERROR,
    usage: kept?.usage ?? null, planLabel: credential.planLabel ?? kept?.planLabel, ...accountOf(credential),
  });
  return kept ? { ...result, fetchedAt: kept.fetchedAt } : result;
};

export const isConfigured = (auth: LegacyAuthFile) => {
  if (!isClaudeConnected(auth)) return false;
  const context = readClaudeCredentialContext();
  return Boolean(context.configDir || context.error || findClaudeCredential(auth, context));
};

const requestUsage = (accessToken: string, signal: AbortSignal, redirect: RequestRedirect = 'follow') => fetchWithOutboundProxy(USAGE_URL, {
  method: 'GET',
  redirect,
  headers: {
    Authorization: `Bearer ${accessToken}`,
    'anthropic-beta': OAUTH_BETA_HEADER
  },
  signal
});

const legacyAccountWindow = z.looseObject({ utilization: reportedNumber });
const accountAmount = z.looseObject({ amount_minor: reportedNumber.nullish() }).nullish();
const accountQuotaPayload = z.looseObject({
  limits: z.array(z.looseObject({ kind: z.string(), percent: z.unknown() }).refine(({ kind, percent }) =>
    !['session', 'weekly_all', 'weekly_scoped'].includes(kind) || reportedNumber.safeParse(percent).success)).nullish(),
  five_hour: legacyAccountWindow.nullish(),
  seven_day: legacyAccountWindow.nullish(),
  spend: z.looseObject({ enabled: z.boolean(), percent: reportedNumber.nullish(), used: accountAmount, limit: accountAmount }).nullish(),
}).refine((payload) => 'limits' in payload || 'five_hour' in payload || 'seven_day' in payload || 'spend' in payload);

export const readClaudeAccountUsage = async ({ accessToken }: { accessToken: string }, deadline: AbortSignal) => {
  const cooldown = activeCooldown(providerId, accessToken);
  if (cooldown) return { status: 'cooldown', ...cooldown } as const;
  const response = await requestUsage(accessToken, AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]), 'error');
  if (response.status === 401) return { status: 'expired' } as const;
  if (response.status === 403) return { status: 'unsupported' } as const;
  if (response.status === 429) return { status: 'cooldown', ...startCooldown(providerId, accessToken, response, CLAUDE_COOLDOWN) } as const;
  if (!response.ok) return { status: 'transient' } as const;
  const payload = accountQuotaPayload.safeParse(await response.json());
  if (!payload.success) return { status: 'transient' } as const;
  const usage = toClaudeUsage(payload.data);
  if (payload.data.spend?.enabled && !usage.windows.extra_usage) return { status: 'transient' } as const;
  return { status: 'fresh', usage, planLabel: null } as const;
};

const fetchQuotaUncoalesced = async (context: ClaudeCredentialContext, isCurrent: () => boolean) => {
  let auth;
  try {
    auth = await readOpenCodeCredentials();
  } catch (error) {
    return failure(error instanceof Error ? error.message : 'Request failed');
  }
  if (!isClaudeConnected(auth)) return failure('Not configured', { configured: false });
  if (context.error) return failure(context.error);
  const credential = findClaudeCredential(auth, context);
  if (!credential) {
    if (context.configDir) return failure(CLAUDE_HOME_UNREADABLE_ERROR);
    return failure('Not configured', { configured: false });
  }
  if (!isCurrent()) return failure(ACCOUNT_CHANGED_ERROR);

  const fingerprint = fingerprintOf(credential);

  const access = claudeAccessState(credential);
  if (access === 'renewable') return accessExpired(fingerprint, credential);
  if (access === 'login-expired') return loginExpired(credential, context);

  if (activeCooldown(providerId, credential.accessToken)) {
    return cachedResultFor(fingerprint, credential)
      ?? failure(RATE_LIMITED_ERROR);
  }

  let response;
  try {
    response = await requestUsage(credential.accessToken, AbortSignal.timeout(REQUEST_TIMEOUT_MS));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') return failure('Request timed out');
    return failure(error instanceof Error ? error.message : 'Request failed');
  }

  if (!isCurrent()) return failure(ACCOUNT_CHANGED_ERROR);

  if (response.status === 429) {
    startCooldown(providerId, credential.accessToken, response, CLAUDE_COOLDOWN);
    return cachedResultFor(fingerprint, credential)
      ?? failure(RATE_LIMITED_ERROR);
  }

  if (response.status === 401) {
    return loginExpired(credential, context);
  }

  if (response.status === 403) {
    return failure(USAGE_DENIED_ERROR);
  }

  if (!response.ok) {
    return failure(`API error: ${response.status}`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') return failure('Request timed out');
    return failure('Unexpected response from Anthropic');
  }
  if (!isCurrent()) return failure(ACCOUNT_CHANGED_ERROR);

  const { windows, models } = toClaudeUsage(payload);
  const usage = Object.keys(models).length > 0 ? { windows, models } : { windows };
  cachedUsage = { fingerprint, usage, planLabel: credential.planLabel, fetchedAt: Date.now() };

  return buildResult({
    providerId,
    providerName,
    ok: true,
    configured: true,
    usage,
    planLabel: credential.planLabel,
    ...accountOf(credential),
  });
};

const sameSelection = (a: ClaudeCredentialContext, b: ClaudeCredentialContext) =>
  a.configDir === b.configDir && a.error === b.error;

const selectionOf = (context: ClaudeCredentialContext) =>
  createHash('sha256').update(JSON.stringify([context.configDir, context.error])).digest('hex').slice(0, 16);

export const fetchQuota = () => {
  const context = readClaudeCredentialContext();
  if (pendingFetch && sameSelection(pendingFetch.context, context)) return pendingFetch.promise;

  const selection = selectionOf(context);
  const isCurrent = () => pendingFetch === pending && sameSelection(readClaudeCredentialContext(), context);
  const pending: PendingFetch = {
    context,
    promise: fetchQuotaUncoalesced(context, isCurrent)
      .then((result): QuotaResult => {
        const current = readClaudeCredentialContext();
        if (result.error === ACCOUNT_CHANGED_ERROR || !sameSelection(current, context)) {
          return { ...failure(ACCOUNT_CHANGED_ERROR), selection: selectionOf(current) };
        }
        return { ...result, selection };
      })
      .finally(() => {
        if (pendingFetch === pending) pendingFetch = null;
      }),
  };
  pendingFetch = pending;
  return pending.promise;
};

export const forgetClaudeUsage = () => {
  cachedUsage = null;
  clearCooldowns(providerId);
  pendingFetch = null;
};

export const resetClaudeQuotaCache = () => {
  cachedUsage = null;
  clearCooldowns(providerId);
  pendingFetch = null;
};
