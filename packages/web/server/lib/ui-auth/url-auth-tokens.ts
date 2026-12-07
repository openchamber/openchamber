import crypto from 'node:crypto';

import type { RemoteClient } from '../client-auth/contracts.js';
import type { SessionAccount } from './account-session.js';
import type { UrlAuthScope } from './url-auth-paths.js';

export const URL_AUTH_TOKEN_TTL_MS = 60 * 1000;
export const URL_AUTH_TOKEN_PREFIX = 'oc_url_';

export type { UrlAuthScope };

export interface UrlAuthIssuedTo {
  client?: RemoteClient;
  hubServerId?: string | null;
  account?: SessionAccount | null;
}

export interface UrlAuthentication extends UrlAuthIssuedTo {
  ok: true;
  sessionToken: string;
}

interface UrlAuthEntry {
  sessionToken: string;
  expiresAt: number;
  scope: UrlAuthScope | null;
  issuedTo: UrlAuthIssuedTo | null;
}

export function createUrlAuthTokens(now: () => number = Date.now) {
  const entries = new Map<string, UrlAuthEntry>();

  const sweep = () => {
    for (const [token, entry] of entries) if (entry.expiresAt <= now()) entries.delete(token);
  };

  const issue = (sessionToken: string, scope: UrlAuthScope | null = null, issuedTo: UrlAuthIssuedTo | null = null) => {
    sweep();
    const token = `${URL_AUTH_TOKEN_PREFIX}${crypto.randomBytes(24).toString('base64url')}`;
    const expiresAt = now() + URL_AUTH_TOKEN_TTL_MS;
    entries.set(token, { sessionToken, expiresAt, scope, issuedTo });
    return { token, expiresAt, expiresIn: URL_AUTH_TOKEN_TTL_MS };
  };

  const find = (token: string | null) => {
    if (!token || !token.startsWith(URL_AUTH_TOKEN_PREFIX)) return null;
    const entry = entries.get(token);
    if (!entry || entry.expiresAt <= now()) {
      entries.delete(token);
      return null;
    }
    return entry;
  };

  const authenticationOf = (entry: UrlAuthEntry) => {
    const authentication: UrlAuthentication = { ok: true, sessionToken: entry.sessionToken || 'url:authenticated' };
    if (entry.issuedTo?.client) authentication.client = entry.issuedTo.client;
    if (entry.issuedTo?.hubServerId !== undefined) authentication.hubServerId = entry.issuedTo.hubServerId;
    return authentication;
  };

  const revokeClient = (clientId: string) => {
    for (const [token, entry] of entries) if (entry.issuedTo?.client?.id === clientId) entries.delete(token);
  };

  return { issue, find, authenticationOf, revokeClient, clear: () => entries.clear() };
}
