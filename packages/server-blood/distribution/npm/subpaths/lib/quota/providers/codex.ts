import { z } from 'zod';
import { accountResponse, cliAllowed, unlessTimeout, usageRequest, usageStatus } from '../../../quota-account.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { activeCooldown, startCooldown } from '../utils/cooldown.js';
import { asNonEmptyString, buildResult, reportedNumber, toNumber } from '../utils/index.js';
import { readCodexCliLogin, signInEmailOf } from './codex-cli.js';
import { codexAccessToken, codexCredentialEntry } from './codex-credential.js';
import { codexUnauthorizedMessage } from './codex-unauthorized.js';
import { asFields, codexStoredLabel, codexUsageWindows } from './codex-usage.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';

export const providerId = 'codex';
export const providerName = 'Codex';
export const isConfigured = (auth: LegacyAuthFile) => Boolean(codexCredentialEntry(auth));
const policy = { fallbackMs: 15000 };
const window = z.looseObject({ used_percent: reportedNumber });
const spend = z.looseObject({ used_percent: reportedNumber.nullish(), used: reportedNumber.nullish(), limit: reportedNumber.nullish() })
  .refine(row => toNumber(row.used_percent) !== null || (toNumber(row.used) !== null && toNumber(row.limit) !== null));
const account = z.looseObject({
  account_id: z.string().nullish(), plan_type: z.string().nullish(),
  rate_limit: z.object({ primary_window: window.nullish(), secondary_window: window.nullish() }).nullish(),
  credits: z.looseObject({ balance: reportedNumber.nullish(), unlimited: z.boolean().optional() }).nullish(),
  spend_control: z.object({ individual_limit: spend.nullish() }).nullish(),
}).refine(row => 'rate_limit' in row || 'credits' in row || 'spend_control' in row || 'plan_type' in row);

export async function readCodexAccountUsage(login: { accessToken: string; accountId: string | null }, deadline: AbortSignal) {
  const response = await accountResponse(providerId, login, deadline, policy);
  if (response.status !== 'fresh') return response;
  const parsed = account.safeParse(response.data);
  if (!parsed.success) return { status: 'transient' } as const;
  if (usageStatus(200, parsed.data, login.accountId) === 'unsupported') return { status: 'unsupported' } as const;
  return { status: 'fresh', usage: { windows: codexUsageWindows(parsed.data) }, planLabel: asNonEmptyString(parsed.data.plan_type) } as const;
}

const failure = (error: string, configured = true) => buildResult({ providerId, providerName, configured, ok: false, error });
export async function fetchQuota() {
  const entry = codexCredentialEntry(await readOpenCodeCredentials());
  const accessToken = codexAccessToken(entry);
  if (!accessToken) return failure('Not configured', false);
  try {
    const stored = { accessToken, accountId: entry?.accountId };
    for (const cli of [false, true]) {
      const login = cli ? readCodexCliLogin() : stored;
      if (!login) break;
      if (activeCooldown(providerId, login.accessToken)) return failure('API error: 429');
      const request = usageRequest(providerId, login, AbortSignal.timeout(15000));
      const response = cli ? await request.catch(unlessTimeout) : await request;
      if (!response) break;
      if (response.status === 429) {
        startCooldown(providerId, login.accessToken, response, policy);
        return failure('API error: 429');
      }
      if (response.ok) {
        const data = asFields(await response.json());
        const email = asNonEmptyString(data?.email);
        const accountLabel = cli ? email ?? signInEmailOf(login.accessToken) : codexStoredLabel(entry, data) ?? email;
        return buildResult({ providerId, providerName, configured: true, ok: true, usage: { windows: codexUsageWindows(data) },
          accountLabel, accountSource: cli ? 'codex-cli' : undefined });
      }
      if (cli) break;
      if (response.status !== 401) return failure(`API error: ${response.status}`);
      if (!cliAllowed(asFields(await response.json().catch(unlessTimeout)), true)) return failure(codexUnauthorizedMessage(entry));
    }
    return failure('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') return failure('Request timed out');
    return failure(error instanceof Error ? error.message : 'Request failed');
  }
}
