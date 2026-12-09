import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import { buildResult, asNonEmptyString } from '../utils/index.js';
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

export const isConfigured = (auth: LegacyAuthFile) => Boolean(codexCredentialEntry(auth));

const requestUsage = ({ accessToken, accountId }: UsageCredential) => {
  const headers: UsageHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json'
  };
  if (accountId) headers['ChatGPT-Account-Id'] = `${accountId}`;
  return fetchWithOutboundProxy(USAGE_URL, {
    method: 'GET',
    redirect: 'error',
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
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

const failure = (error: string, configured = true) => buildResult({ providerId, providerName, ok: false, configured, error });

const isTimeout = (error: unknown): error is DOMException => error instanceof DOMException && error.name === 'TimeoutError';

const unlessTimedOut = (error: Error) => {
  if (isTimeout(error)) throw error;
  return null;
};

const usageFromCodexCli = async () => {
  const login = readCodexCliLogin();
  if (!login) return null;
  const response = await requestUsage(login).catch(unlessTimedOut);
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

  try {
    const response = await requestUsage({ accessToken, accountId });
    if (response.ok) {
      const payload = asFields(await response.json());
      return usageResult(payload, codexStoredLabel(entry, payload) ?? asNonEmptyString(payload?.email));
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
