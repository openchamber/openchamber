import { accountRelayOrigin } from '@openchamber/account-core';

const ACCOUNTS_LAUNCHED = false;

export const PRODUCTION_ACCOUNT_API_URL = 'https://api.openchamber.dev';

const isLoopbackHost = (hostname: string) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');

export const resolveAccountApiUrl = (env: Record<string, string | undefined>): string | null => {
  const override = (env.OPENCHAMBER_ACCOUNT_API_URL ?? '').trim();
  if (override) {
    const parsed = URL.parse(override);
    if (!parsed || parsed.username || parsed.password) return null;
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) return null;
    return parsed.origin;
  }
  return ACCOUNTS_LAUNCHED ? PRODUCTION_ACCOUNT_API_URL : null;
};

export const resolveAccountRelayUrl = (apiUrl: string, env: Record<string, string | undefined>): string | null => {
  const override = apiUrl === resolveAccountApiUrl(env) ? env.OPENCHAMBER_ACCOUNT_RELAY_URL : undefined;
  return accountRelayOrigin(apiUrl, override);
};
