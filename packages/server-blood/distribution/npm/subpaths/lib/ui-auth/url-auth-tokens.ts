import { randomBytes } from 'node:crypto';
import type * as API from '../../../contracts/lib/ui-auth/url-auth-tokens.js';
export type { UrlAuthentication, UrlAuthIssuedTo, UrlAuthScope } from '../../../contracts/lib/ui-auth/url-auth-tokens.js';

type Entry = NonNullable<ReturnType<ReturnType<typeof API.createUrlAuthTokens>['find']>>;
export const URL_AUTH_TOKEN_TTL_MS = 60000;
export const URL_AUTH_TOKEN_PREFIX = 'oc_url_';
export const createUrlAuthTokens: typeof API.createUrlAuthTokens = (now = Date.now) => {
  const entries = new Map<string, Entry>();
  return {
    issue(sessionToken, scope = null, issuedTo = null) {
      for (const [token, { expiresAt }] of entries) if (expiresAt <= now()) entries.delete(token);
      const token = `${URL_AUTH_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`;
      const expiresAt = now() + URL_AUTH_TOKEN_TTL_MS;
      entries.set(token, { sessionToken, expiresAt, scope, issuedTo });
      return { token, expiresAt, expiresIn: URL_AUTH_TOKEN_TTL_MS };
    },
    find(token) {
      if (!token?.startsWith(URL_AUTH_TOKEN_PREFIX)) return null;
      const entry = entries.get(token);
      if (entry && entry.expiresAt > now()) return entry;
      entries.delete(token);
      return null;
    },
    authenticationOf({ sessionToken, issuedTo }) {
      const result: API.UrlAuthentication = { ok: true, sessionToken: sessionToken || 'url:authenticated' };
      if (issuedTo?.client) result.client = issuedTo.client;
      if (issuedTo?.hubServerId !== undefined) result.hubServerId = issuedTo.hubServerId;
      return result;
    },
    revokeClient(id) { for (const [token, { issuedTo }] of entries) if (issuedTo?.client?.id === id) entries.delete(token); },
    clear: () => entries.clear(),
  };
};
