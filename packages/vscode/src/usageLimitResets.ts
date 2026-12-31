import { z } from 'zod';

import { CLAUDE_CODE_USER_AGENT, CLAUDE_LIMIT_RESETS_URL, claudeLimitResetsOf, claudeUsagePayloadOf, warnWhenClaudeRefusesClientVersion } from '../../host-shared/lib/quota/providers/claude/limit-resets.js';
import { CLAUDE_ACCESS_EXPIRED_ERROR, CLAUDE_SESSION_EXPIRED_ERROR, claudeAccessState } from '../../host-shared/lib/quota/providers/claude/auth.js';
import { CODEX_RESET_CREDITS_URL, codexLimitResetFieldsOf, codexLimitResetsOf } from '../../host-shared/lib/quota/providers/codex-limit-resets.js';
import { readCodexCliLogin } from '../../host-shared/lib/quota/providers/codex-cli.js';
import { codexAccessToken, codexCredentialEntry } from '../../host-shared/lib/quota/providers/codex-credential.js';
import { asNonEmptyString } from '../../host-shared/lib/quota/utils/transformers.js';
import type { UsageLimitResets } from '../../host-shared/lib/quota/utils/contracts.js';
import { findClaudeLogin } from './claudeLogin';
import { readOpenCodeCredentials } from './opencodeAuth';
import { requestCodexUsage, requestUsageWithDeadline, type UsageResponse } from './usageRequest';

type CodexLogin = { accessToken: string; accountId: string | null | undefined };

const NO_CLAIM_ACCOUNT = '';

const readClaudeLimitResets = async (accessToken: string): Promise<UsageLimitResets> => {
  const response = await requestUsageWithDeadline(CLAUDE_LIMIT_RESETS_URL, {
    method: 'GET',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'anthropic-beta': 'oauth-2025-04-20',
      'User-Agent': CLAUDE_CODE_USER_AGENT,
    },
  });
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  const payload = claudeUsagePayloadOf(await response.json());
  warnWhenClaudeRefusesClientVersion(payload);
  return { limitResets: claudeLimitResetsOf(payload, Date.now()), account: NO_CLAIM_ACCOUNT };
};

const codexFieldsOf = async (response: UsageResponse) => codexLimitResetFieldsOf(await response.json());

const readCodexResetCredits = async ({ accessToken, accountId }: CodexLogin) => {
  const headers = new Headers({ Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' });
  if (accountId) headers.set('ChatGPT-Account-Id', accountId);
  const response = await requestUsageWithDeadline(CODEX_RESET_CREDITS_URL, { method: 'GET', redirect: 'error', headers });
  return response.ok ? codexFieldsOf(response) : null;
};

const accessEnforcementRefusalSchema = z.object({ error: z.object({ type: z.literal('rejected_by_access_enforcement') }) });

const isAccessEnforcementRefusal = async (response: UsageResponse) => response.status === 401
  && accessEnforcementRefusalSchema.safeParse(await response.json().catch(() => null)).success;

const readCodexLimitResets = async (stored: CodexLogin): Promise<UsageLimitResets> => {
  let login: CodexLogin = stored;
  let response = await requestCodexUsage(login.accessToken, login.accountId);
  const cliLogin = await isAccessEnforcementRefusal(response) ? readCodexCliLogin() : null;
  if (cliLogin) {
    login = cliLogin;
    response = await requestCodexUsage(login.accessToken, login.accountId);
  }
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  const usage = await codexFieldsOf(response);
  return { limitResets: await codexLimitResetsOf(usage, () => readCodexResetCredits(login)), account: NO_CLAIM_ACCOUNT };
};

export const fetchQuotaLimitResets = async (providerId: string): Promise<UsageLimitResets> => {
  const auth = await readOpenCodeCredentials();
  if (providerId === 'claude') {
    const { credential } = findClaudeLogin(auth);
    if (!credential) throw new Error('Not configured');
    const access = claudeAccessState(credential);
    if (access !== 'valid') throw new Error(access === 'renewable' ? CLAUDE_ACCESS_EXPIRED_ERROR : CLAUDE_SESSION_EXPIRED_ERROR);
    return readClaudeLimitResets(credential.accessToken);
  }
  if (providerId === 'codex') {
    const entry = codexCredentialEntry(auth);
    const accessToken = codexAccessToken(entry);
    if (!accessToken) throw new Error('Not configured');
    return readCodexLimitResets({ accessToken, accountId: asNonEmptyString(entry?.accountId) });
  }
  throw new Error('Unsupported quota provider');
};
