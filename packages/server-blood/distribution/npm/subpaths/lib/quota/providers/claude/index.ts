import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../../../native.js';
import { accountResponse, usageRequest } from '../../../../quota-account.js';
import { readOpenCodeCredentials } from '../../../opencode/auth.js';
import { activeCooldown, clearCooldowns, startCooldown } from '../../utils/cooldown.js';
import { buildResult, reportedNumber } from '../../utils/index.js';
import { toClaudeUsage } from './transforms.js';
import {
  CLAUDE_ACCESS_EXPIRED_ERROR, CLAUDE_HOME_UNREADABLE_ERROR, CLAUDE_SESSION_EXPIRED_ERROR,
  claudeAccessState, claudeAccountSource, claudeLoginExpiry, findClaudeCredential, isClaudeConnected,
  readClaudeCredentialContext, type ClaudeCredentialContext, type ClaudeCredential,
} from './auth.js';
import type { ProviderUsage, QuotaResult } from '../../utils/contracts.js';
import type { LegacyAuthFile } from '../../../opencode/auth.js';

export const providerId = 'claude';
export const providerName = 'Claude';
export const CLAUDE_COOLDOWN = { fallbackMs: 300000, maxMs: 3600000 };
const changed = 'Claude usage account changed. Refresh usage again.';
const same = binding<(a: ClaudeCredentialContext, b: ClaudeCredentialContext) => boolean>('quota.selection');
type Cache = { fingerprint: string; usage: ProviderUsage; fetchedAt: number; planLabel: string | null };
type Pending = { context: ClaudeCredentialContext; promise: Promise<QuotaResult> };
let cache: Cache | null = null;
let pending: Pending | null = null;
const info = (login: ClaudeCredential) => ({ providerId, providerName, accountLabel: login.accountLabel ?? null,
  planLabel: login.planLabel, ...claudeAccountSource(login) });
const cached = binding<(state: Cache | null, key: string, input: ReturnType<typeof info>, error: string | null,
  format: typeof buildResult) => QuotaResult | null>('quota.cached');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const selection = (context: ClaudeCredentialContext) => hash(JSON.stringify([context.configDir, context.error])).slice(0, 16);
const failure = (error: string, configured = true) => buildResult({ providerId, providerName, ok: false, configured, error });
export function isConfigured(auth: LegacyAuthFile) {
  if (!isClaudeConnected(auth)) return false;
  const context = readClaudeCredentialContext();
  return Boolean(context.configDir || context.error || findClaudeCredential(auth, context));
}
const legacy = z.looseObject({ utilization: reportedNumber });
const amount = z.looseObject({ amount_minor: reportedNumber.nullish() }).nullish();
const account = z.looseObject({
  limits: z.array(z.looseObject({ kind: z.string(), percent: z.unknown() }).refine(row =>
    !['session', 'weekly_all', 'weekly_scoped'].includes(row.kind) || reportedNumber.safeParse(row.percent).success)).nullish(),
  five_hour: legacy.nullish(), seven_day: legacy.nullish(),
  spend: z.looseObject({ enabled: z.boolean(), percent: reportedNumber.nullish(), used: amount, limit: amount }).nullish(),
}).refine(row => 'limits' in row || 'five_hour' in row || 'seven_day' in row || 'spend' in row);
export async function readClaudeAccountUsage({ accessToken }: { accessToken: string }, deadline: AbortSignal) {
  const response = await accountResponse(providerId, { accessToken }, deadline, CLAUDE_COOLDOWN);
  if (response.status !== 'fresh') return response;
  const parsed = account.safeParse(response.data);
  if (!parsed.success) return { status: 'transient' } as const;
  const usage = toClaudeUsage(parsed.data);
  if (parsed.data.spend?.enabled && !usage.windows.extra_usage) return { status: 'transient' } as const;
  return { status: 'fresh', usage, planLabel: null } as const;
}

async function read(context: ClaudeCredentialContext, current: () => boolean): Promise<QuotaResult> {
  let auth;
  try { auth = await readOpenCodeCredentials(); }
  catch (error) { return failure(error instanceof Error ? error.message : 'Request failed'); }
  if (!isClaudeConnected(auth)) return failure('Not configured', false);
  if (context.error) return failure(context.error);
  const login = findClaudeCredential(auth, context);
  if (!login) return context.configDir ? failure(CLAUDE_HOME_UNREADABLE_ERROR) : failure('Not configured', false);
  if (!current()) return failure(changed);
  const fingerprint = hash(`${login.accessToken}\0${login.refreshToken ?? ''}`);
  const expired = () => ({ ...failure(CLAUDE_SESSION_EXPIRED_ERROR), ...claudeLoginExpiry(login, context) });
  const kept = (error: string | null) => cached(cache, fingerprint, info(login), error, buildResult) ?? failure('Rate limited. Retrying soon.');
  const access = claudeAccessState(login);
  if (access === 'login-expired') return expired();
  if (access === 'renewable') return kept(CLAUDE_ACCESS_EXPIRED_ERROR);
  if (activeCooldown(providerId, login.accessToken)) return kept(null);
  let response;
  try {
    response = await usageRequest(providerId, login, AbortSignal.timeout(15000), 'follow');
    if (!current()) return failure(changed);
    if (response.status === 429) {
      startCooldown(providerId, login.accessToken, response, CLAUDE_COOLDOWN);
      return kept(null);
    }
    if (response.status === 401) return expired();
    if (response.status === 403) return failure('Anthropic does not let this Claude token read usage. A token from `claude setup-token` cannot; a Claude Code sign-in (`/login`) can.');
    if (!response.ok) return failure(`API error: ${response.status}`);
    const payload = await response.json();
    if (!current()) return failure(changed);
    const { windows, models } = toClaudeUsage(payload);
    const usage = Object.keys(models).length ? { windows, models } : { windows };
    cache = { fingerprint, usage, fetchedAt: Date.now(), planLabel: login.planLabel };
    return buildResult({ ...info(login), usage, ok: true, configured: true });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') return failure('Request timed out');
    return failure(response ? 'Unexpected response from Anthropic' : error instanceof Error ? error.message : 'Request failed');
  }
}

export function fetchQuota() {
  const context = readClaudeCredentialContext();
  if (pending && same(pending.context, context)) return pending.promise;
  const task: Pending = { context, promise: read(context, () => task === pending && same(context, readClaudeCredentialContext()))
    .then(result => {
      const current = readClaudeCredentialContext();
      if (result.error === changed || !same(context, current)) return { ...failure(changed), selection: selection(current) };
      return { ...result, selection: selection(context) };
    }).finally(() => { if (pending === task) pending = null; }) };
  pending = task;
  return task.promise;
}
export function forgetClaudeUsage() {
  cache = null;
  pending = null;
  clearCooldowns(providerId);
}
export function resetClaudeQuotaCache() { forgetClaudeUsage(); }
