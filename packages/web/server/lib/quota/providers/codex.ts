import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import { z } from 'zod';
import { activeCooldown, startCooldown } from '../utils/cooldown.js';
import { buildResult, asNonEmptyString, reportedNumber, toNumber } from '../utils/index.js';
import { codexUnauthorizedMessage } from './codex-unauthorized.js';
import { readCodexCliLogin, signInEmailOf } from './codex-cli.js';
import { codexAccessToken, codexCredentialEntry } from './codex-credential.js';
import { asFields, codexStoredLabel, codexUsageWindows, type CodexFields } from './codex-usage.js';

interface UsageCredential {
  accessToken: unknown;
  accountId?: unknown;
}

type UsageHeaders = {
  Authorization: string;
  'Content-Type': string;
  'ChatGPT-Account-Id'?: string;
};

export const providerId = 'codex';
export const providerName = 'Codex';

const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const REQUEST_TIMEOUT_MS = 15_000;
const COOLDOWN = { fallbackMs: 15_000 };
const RATE_LIMITED_ERROR = 'API error: 429';

export const isConfigured = (auth: LegacyAuthFile) => Boolean(codexCredentialEntry(auth));

const requestUsage = ({ accessToken, accountId }: UsageCredential, signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)) => {
  const headers: UsageHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json'
  };
  if (accountId) headers['ChatGPT-Account-Id'] = `${accountId}`;
  return fetchWithOutboundProxy(USAGE_URL, {
    method: 'GET',
    redirect: 'error',
    headers,
    signal
  });
};

const usageResult = (payload: CodexFields | null, accountLabel: string | null, accountSource?: 'codex-cli') => buildResult({
  providerId,
  providerName,
  ok: true,
  configured: true,
  usage: { windows: codexUsageWindows(payload) },
  accountLabel,
  accountSource,
});

const accountQuotaWindow = z.looseObject({ used_percent: reportedNumber });
const accountSpendLimit = z.looseObject({
  used_percent: reportedNumber.nullish(),
  used: reportedNumber.nullish(),
  limit: reportedNumber.nullish(),
}).refine(({ used_percent, used, limit }) =>
  toNumber(used_percent) !== null || (toNumber(used) !== null && toNumber(limit) !== null));
const accountQuotaPayload = z.looseObject({
  account_id: z.string().nullish(),
  plan_type: z.string().nullish(),
  rate_limit: z.object({ primary_window: accountQuotaWindow.nullish(), secondary_window: accountQuotaWindow.nullish() }).nullish(),
  credits: z.looseObject({ balance: reportedNumber.nullish(), unlimited: z.boolean().optional() }).nullish(),
  spend_control: z.object({ individual_limit: accountSpendLimit.nullish() }).nullish(),
}).refine((payload) => 'rate_limit' in payload || 'credits' in payload || 'spend_control' in payload || 'plan_type' in payload);

export const readCodexAccountUsage = async (credential: { accessToken: string; accountId: string | null }, deadline: AbortSignal) => {
  const cooldown = activeCooldown(providerId, credential.accessToken);
  if (cooldown) return { status: 'cooldown', ...cooldown } as const;
  const response = await requestUsage(credential, AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]));
  if (response.status === 401) {
    const body = asFields(await response.json().catch(unlessTimedOut));
    return { status: asFields(body?.error)?.type === 'rejected_by_access_enforcement' ? 'unsupported' : 'expired' } as const;
  }
  if (response.status === 403) return { status: 'unsupported' } as const;
  if (response.status === 429) return { status: 'cooldown', ...startCooldown(providerId, credential.accessToken, response, COOLDOWN) } as const;
  if (!response.ok) return { status: 'transient' } as const;

  const parsed = accountQuotaPayload.safeParse(await response.json());
  if (!parsed.success) return { status: 'transient' } as const;
  const payload = parsed.data;
  const returnedId = asNonEmptyString(payload.account_id);
  if (credential.accountId && returnedId && returnedId !== credential.accountId) return { status: 'unsupported' } as const;
  return {
    status: 'fresh',
    usage: { windows: codexUsageWindows(payload) },
    planLabel: asNonEmptyString(payload.plan_type),
  } as const;
};

const failure = (error: string, configured = true) => buildResult({ providerId, providerName, ok: false, configured, error });

const isTimeout = (error: unknown): error is DOMException => error instanceof DOMException && error.name === 'TimeoutError';

const unlessTimedOut = (error: Error) => {
  if (isTimeout(error)) throw error;
  return null;
};

const usageFromCodexCli = async () => {
  const login = readCodexCliLogin();
  if (!login) return null;
  if (activeCooldown(providerId, login.accessToken)) return failure(RATE_LIMITED_ERROR);
  const response = await requestUsage(login).catch(unlessTimedOut);
  if (response?.status === 429) {
    startCooldown(providerId, login.accessToken, response, COOLDOWN);
    return failure(RATE_LIMITED_ERROR);
  }
  if (!response?.ok) return null;
  const payload = asFields(await response.json());
  return usageResult(payload, asNonEmptyString(payload?.email) ?? signInEmailOf(login.accessToken), 'codex-cli');
};

export const fetchQuota = async () => {
  const auth = await readOpenCodeCredentials();
  const entry = codexCredentialEntry(auth);
  const accessToken = codexAccessToken(entry);
  const accountId = entry?.accountId;

  if (!accessToken) return failure('Not configured', false);
  if (activeCooldown(providerId, String(accessToken))) return failure(RATE_LIMITED_ERROR);

  try {
    const response = await requestUsage({ accessToken, accountId });
    if (response.ok) {
      const payload = asFields(await response.json());
      return usageResult(payload, codexStoredLabel(entry, payload) ?? asNonEmptyString(payload?.email));
    }
    if (response.status === 429) {
      startCooldown(providerId, String(accessToken), response, COOLDOWN);
      return failure(RATE_LIMITED_ERROR);
    }
    if (response.status !== 401) return failure(`API error: ${response.status}`);

    const body = asFields(await response.json().catch(unlessTimedOut));
    if (asNonEmptyString(asFields(body?.error)?.type) !== 'rejected_by_access_enforcement') {
      return failure(codexUnauthorizedMessage(entry));
    }
    return await usageFromCodexCli()
      ?? failure('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
  } catch (error) {
    if (isTimeout(error)) return failure('Request timed out');
    return failure(error instanceof Error ? error.message : 'Request failed');
  }
};
