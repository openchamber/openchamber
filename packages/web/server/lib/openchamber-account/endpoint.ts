export const ACCOUNTS_LAUNCHED = false;

export const PRODUCTION_ACCOUNT_API_URL = 'https://api.openchamber.dev';

export const ACCOUNT_API_URL_ENV = 'OPENCHAMBER_ACCOUNT_API_URL';

const isLoopbackHost = (hostname: string) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');

export const resolveAccountApiUrl = (env: Record<string, string | undefined>): string | null => {
  const override = (env[ACCOUNT_API_URL_ENV] ?? '').trim();
  if (override) {
    const parsed = URL.parse(override);
    if (!parsed || parsed.username || parsed.password) return null;
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) return null;
    return parsed.origin;
  }
  return ACCOUNTS_LAUNCHED ? PRODUCTION_ACCOUNT_API_URL : null;
};
