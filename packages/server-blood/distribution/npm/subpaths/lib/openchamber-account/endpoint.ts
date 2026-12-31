import { resolveAccountApiUrl } from '@openchamber/ui/browser/vite-account-endpoint.ts';

export { resolveAccountApiUrl, resolveAccountRelayUrl, PRODUCTION_ACCOUNT_API_URL } from '@openchamber/ui/browser/vite-account-endpoint.ts';
export const ACCOUNT_API_URL_ENV = 'OPENCHAMBER_ACCOUNT_API_URL';
export const ACCOUNT_RELAY_URL_ENV = 'OPENCHAMBER_ACCOUNT_RELAY_URL';
export const ACCOUNTS_LAUNCHED = resolveAccountApiUrl({}) !== null;
export const accountsEnabled = (env: NodeJS.ProcessEnv = process.env) => resolveAccountApiUrl(env) !== null;
