import { randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import { createPkcePair, exchangeAuthorizationCode, postTokenForm } from '../guests/oauth.js';
import type * as API from '../../../contracts/lib/trackers/extension-oauth.js';
export type { TrackerOAuthClient, TrackerOAuthTarget } from '../../../contracts/lib/trackers/extension-oauth.js';

type SignIn = ReturnType<typeof API.createTrackerOAuth>;
type Pending = NonNullable<ReturnType<SignIn['take']>>;
type Book = { states: Map<string, Pending>; latest: Map<string, string>; attempts: Map<string, { attempt: string; connection: symbol }> };
const lifetimeMs = 600000;
const book = binding<<T = null>(book: Book, action: 'prepare' | 'take' | 'drop' | 'cancel', provider: string, value?: string, now?: number) => T | null>('trackers.signIn');

export const trackerRedirectUri: typeof API.trackerRedirectUri = (origin, id) =>
  `${origin.replace(/\/+$/, '')}/api/tracker/${encodeURIComponent(id)}/oauth/callback`;
export const resolveOAuthEndpoint: typeof API.resolveOAuthEndpoint = (value, instance) =>
  value.startsWith('/') ? new URL(value, instance).toString() : value;
export const oauthTargetOf: typeof API.oauthTargetOf = ({ authorizeUrl, tokenUrl }, instance) => ({
  authorizeUrl: resolveOAuthEndpoint(authorizeUrl, instance), tokenUrl: resolveOAuthEndpoint(tokenUrl, instance),
});
export const createTrackerOAuth: typeof API.createTrackerOAuth = ({ now = Date.now } = {}) => {
  const entries: Book = { states: new Map(), latest: new Map(), attempts: new Map() };
  return Object.freeze<SignIn>({
    start({ scopes, ...request }) {
      const { providerId, client, target, redirectUri, connection, attempt } = request;
      book(entries, 'prepare', providerId, undefined, now());
      const { verifier, challenge } = createPkcePair();
      const state = randomBytes(32).toString('base64url');
      entries.states.set(state, { ...request, verifier, expiresAt: now() + lifetimeMs });
      entries.latest.set(providerId, state);
      entries.attempts.set(providerId, { attempt, connection });
      const url = new URL(target.authorizeUrl);
      const fields = { response_type: 'code', client_id: client.id, redirect_uri: redirectUri, state,
        code_challenge: challenge, code_challenge_method: 'S256' };
      for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
      if (scopes.length) url.searchParams.set('scope', scopes.join(' '));
      return { authorizationUrl: url.toString(), expiresIn: lifetimeMs / 1000, attempt };
    },
    take: ({ providerId, state }) => book<Pending>(entries, 'take', providerId, state, now()),
    dropProvider(id) { book(entries, 'drop', id); },
    cancel: ({ providerId, attempt }) => book<symbol>(entries, 'cancel', providerId, attempt),
    exchange({ target, redirectUri, client: { id, secret }, verifier }, code) {
      const credentials = { client_id: id, client_secret: secret };
      return exchangeAuthorizationCode(target.tokenUrl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri,
        ...credentials, code_verifier: verifier }, { ...credentials, code });
    },
    refresh: ({ tokenUrl, refreshToken, client }) => postTokenForm(tokenUrl, {
      grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.id, client_secret: client.secret,
    }),
  });
};
