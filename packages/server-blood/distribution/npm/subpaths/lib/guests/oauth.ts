import { createHash, randomBytes } from 'node:crypto';
import {
  GUEST_ACCOUNT_MAX, GUEST_REQUEST_TIMEOUT_MS, guestToolLinkSettingIds, isGuestRequestPath,
  resolveIntegrationApi, resolveIntegrationAuth, type IntegrationContribution,
} from '@openchamber/sdk';
import { binding } from '../../native.js';
import { dropGuestTokens, getGuestAuth, patchGuestAuth, type GuestAuthEntry } from './auth-store.js';
import { extensionSettingsOf } from './settings.js';
import { isJsonObject, isString } from './input-guards.js';
import type { JsonValue } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/oauth.js';

type Integration = IntegrationContribution | undefined;
type Target = NonNullable<GuestAuthEntry['target']>;
type Endpoint = NonNullable<ReturnType<typeof resolveIntegrationApi>>;
type Pending = { guestId: string; codeVerifier: string; redirectUri: string; target: Target; expiresAt: number };
type Public = ReturnType<typeof API.toPublicGuestAuth>;
const pending = new Map<string, Pending>();
const take = binding<(states: Map<string, Pending>, now: number, guest: string, key: string | null) => Pending | null>('spaces.authPending');
const same = binding<(a: Target | null | undefined, b: Target | null | undefined) => boolean>('spaces.authSame');
const published = binding<(fields: NonNullable<IntegrationContribution['settings']>, settings: Public['settings']) =>
  Pick<Public, 'settings' | 'secretsSet'>>('spaces.authPublic');
const linkSettings = binding<(keys: string[], settings: Public['settings']) => Public['settings']>('spaces.authLinks');
const clean = (value: JsonValue | undefined) => isString(value) ? value.trim() : '';
const random = () => randomBytes(32).toString('base64url');
export class GuestOAuthError extends Error {
  constructor(message: string, public code = 'GUEST_OAUTH_FAILED') {
    super(message);
    this.name = 'GuestOAuthError';
  }
}
export function createPkcePair() {
  const verifier = random();
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}
export const guestAuthorizationHeader = (token: string, scheme: string) =>
  scheme === 'bearer' ? `Bearer ${token}` : scheme === 'basic' ? `Basic ${token}` : token;
export const encodeBasicCredential = (user: string, token: string) => Buffer.from(`${user}:${token}`).toString('base64');
export const guestRedirectUri = (origin: string, id: string) => `${origin.replace(/\/+$/, '')}/api/guests/${id}/oauth/callback`;
const endpoint = (integration: Integration) => integration ? resolveIntegrationApi(integration) : null;
export const credentialTarget: typeof API.credentialTarget = integration => {
  const api = endpoint(integration);
  if (!api) return null;
  const { apiOrigin } = api;
  const oauth = integration?.oauth;
  return oauth ? { apiOrigin, authorizeUrl: oauth.authorizeUrl, tokenUrl: oauth.tokenUrl } : { apiOrigin };
};
export const storedTokensUsable: typeof API.storedTokensUsable = (entry, integration) =>
  !!entry?.accessToken && same(entry.target, credentialTarget(integration));
function client(entry: GuestAuthEntry | null | undefined, integration: Integration) {
  if (!same(entry?.clientTarget, credentialTarget(integration))) return { clientId: '', clientSecret: '' };
  return { clientId: clean(entry?.clientId), clientSecret: clean(entry?.clientSecret) };
}
export const toPublicGuestAuth: typeof API.toPublicGuestAuth = (entry, integration, sections) => {
  const extension = extensionSettingsOf(entry, sections);
  const visible = published(integration?.settings ?? [], entry?.settings ?? {});
  return {
    connected: !!entry?.accessToken, account: entry?.account ?? '',
    hasClient: !!(integration ? client(entry, integration).clientId : entry?.clientId),
    settings: { ...visible.settings, ...extension.settings },
    secretsSet: [...visible.secretsSet, ...Object.keys(extension.secrets)],
  };
};
export const toolLinkSettingsOf: typeof API.toolLinkSettingsOf = (entry, guest) => {
  const { settings } = toPublicGuestAuth(entry, guest.integration);
  return linkSettings(guestToolLinkSettingIds(guest.tools), settings);
};
export const takeUsableGuestAuth: typeof API.takeUsableGuestAuth = async (guest, file) => {
  const entry = await getGuestAuth(guest.id, file);
  if (!entry?.accessToken || storedTokensUsable(entry, guest.integration)) return entry;
  await dropGuestTokens(guest.id, file);
  return getGuestAuth(guest.id, file);
};
async function post(url: string, body: string, contentType: string) {
  const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': contentType },
    body, signal: AbortSignal.timeout(GUEST_REQUEST_TIMEOUT_MS) });
  const result: JsonValue = await response.json().catch(() => null);
  const payload = isJsonObject(result) ? result : null;
  const error = clean(payload?.error);
  const message = clean(payload?.error_description) || error;
  if (!response.ok) throw new GuestOAuthError(message || `Token request failed (${response.status})`);
  if (!payload) throw new GuestOAuthError('Token response was empty');
  if (error) throw new GuestOAuthError(message, error.toUpperCase());
  const accessToken = clean(payload.access_token);
  if (!accessToken) throw new GuestOAuthError('Token response was missing access_token');
  const seconds = Number(payload.expires_in);
  const lifetime = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 86400;
  return { accessToken, refreshToken: clean(payload.refresh_token) || null, tokenType: clean(payload.token_type) || 'bearer',
    expiresAt: Date.now() + lifetime * 1000 };
}
export const postTokenForm: typeof API.postTokenForm = async (url, body) => {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) if (value !== undefined) form.append(key, value);
  return post(url, form.toString(), 'application/x-www-form-urlencoded');
};
export const exchangeAuthorizationCode: typeof API.exchangeAuthorizationCode = async (url, form, json) => {
  try { return await postTokenForm(url, form); }
  catch (original) {
    try { return await post(url, JSON.stringify(json), 'application/json'); }
    catch { throw original; }
  }
};
async function probe(api: Endpoint, token: string) {
  if (!api.account) return { ok: true, account: '' };
  const refused = { ok: false, account: '' };
  if (!isGuestRequestPath(api.account.path)) return refused;
  const url = new URL(api.account.path, `${api.apiOrigin}/`);
  if (url.origin !== api.apiOrigin) return refused;
  const response = await fetch(url, {
    headers: { Accept: 'application/json', Authorization: guestAuthorizationHeader(token, api.authorization) },
    signal: AbortSignal.timeout(GUEST_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) return refused;
  let value: JsonValue | undefined = await response.json().catch(() => null);
  for (const part of api.account.name?.split('.') ?? []) {
    if (!isJsonObject(value) || !(part in value)) return { ok: true, account: '' };
    value = value[part];
  }
  return { ok: true, account: api.account.name ? clean(value).slice(0, GUEST_ACCOUNT_MAX) : '' };
}
const missingOAuth = () => new GuestOAuthError('This guest does not declare OAuth.', 'NO_INTEGRATION');
const missingToken = () => new GuestOAuthError('API token is missing.', 'TOKEN_MISSING');
export const saveGuestOAuthClient: typeof API.saveGuestOAuthClient = async ({ guest, persistPath, clientId, clientSecret }) => {
  if (resolveIntegrationAuth(guest.integration ?? {}) !== 'oauth') throw missingOAuth();
  const id = clean(clientId);
  const secret = clean(clientSecret);
  if (!id) throw new GuestOAuthError('Client id is missing.', 'CLIENT_MISSING');
  const clientTarget = credentialTarget(guest.integration);
  if (!clientTarget) throw missingOAuth();
  return patchGuestAuth(guest.id, current => {
    const change: GuestAuthEntry = { clientId: id, clientTarget };
    if (secret) change.clientSecret = secret;
    else if (clean(current?.clientId) !== id || !same(current?.clientTarget, clientTarget)) change.clientSecret = undefined;
    return change;
  }, persistPath);
};
export const saveGuestAccessToken: typeof API.saveGuestAccessToken = async ({ guest, persistPath, token, username }) => {
  if (resolveIntegrationAuth(guest.integration ?? {}) !== 'token') {
    throw new GuestOAuthError('This guest does not accept a pasted token.', 'NO_TOKEN_AUTH');
  }
  const api = endpoint(guest.integration);
  const value = clean(token);
  if (!api || !value) throw missingToken();
  const user = clean(username);
  const basic = api.authorization === 'basic';
  if (basic && !user) throw new GuestOAuthError('Username is missing.', 'USERNAME_MISSING');
  const accessToken = basic ? encodeBasicCredential(user, value) : value;
  const result = await probe(api, accessToken);
  if (api.account && !result.ok) throw new GuestOAuthError('That API token was refused.', 'TOKEN_INVALID');
  const account = result.account || (basic ? user.slice(0, GUEST_ACCOUNT_MAX) : '');
  const target = credentialTarget(guest.integration);
  if (!target) throw missingToken();
  await patchGuestAuth(guest.id, { accessToken, refreshToken: null, tokenType: api.authorization, expiresAt: null,
    account, authorizedAt: Date.now(), target }, persistPath);
  return { connected: true, account };
};
export const startGuestAuthorization: typeof API.startGuestAuthorization = async ({ guest, persistPath, origin }) => {
  const oauth = guest.integration?.oauth;
  if (!oauth || resolveIntegrationAuth(guest.integration ?? {}) !== 'oauth') throw missingOAuth();
  const { clientId } = client(await getGuestAuth(guest.id, persistPath), guest.integration);
  if (!clientId) throw new GuestOAuthError('Client id is missing. Save it in Integrations first.', 'CLIENT_MISSING');
  const { verifier, challenge } = createPkcePair();
  const state = random();
  const redirectUri = guestRedirectUri(origin, guest.id);
  const target = credentialTarget(guest.integration);
  if (!target) throw missingOAuth();
  take(pending, Date.now(), guest.id, null);
  pending.set(state, { guestId: guest.id, codeVerifier: verifier, redirectUri, target, expiresAt: Date.now() + 600000 });
  const url = new URL(oauth.authorizeUrl);
  const fields = { response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state,
    code_challenge: challenge, code_challenge_method: 'S256' };
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  if (oauth.scopes?.length) url.searchParams.set('scope', oauth.scopes.join(' '));
  return { authorizationUrl: url.href, expiresIn: 600 };
};
function tokenUrl(target: Target) {
  if (target.tokenUrl === undefined) throw new Error('OAuth credential target has no token URL');
  return target.tokenUrl;
}
export const consumeGuestAuthorization: typeof API.consumeGuestAuthorization = async ({
  guest, persistPath, code, state, error, errorDescription,
}) => {
  const reason = clean(error);
  const request = take(pending, Date.now(), guest.id, reason ? null : clean(state));
  if (reason) throw new GuestOAuthError(clean(errorDescription) || reason);
  if (!request) throw new GuestOAuthError('Authorization state was missing or expired.', 'STATE_MISMATCH');
  const { target, redirectUri, codeVerifier } = request;
  if (!same(target, credentialTarget(guest.integration))) {
    throw new GuestOAuthError('The extension changed its endpoints while you were signing in. Review it in Settings → Extensions and connect again.', 'TARGET_CHANGED');
  }
  const { clientId, clientSecret } = client(await getGuestAuth(guest.id, persistPath), guest.integration);
  if (!clientId || !code) throw new GuestOAuthError('Authorization code or client credentials were missing.');
  const tokens = await exchangeAuthorizationCode(tokenUrl(target), {
    grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret, code_verifier: codeVerifier,
  }, { client_id: clientId, client_secret: clientSecret, code });
  const api = endpoint(guest.integration);
  const account = api ? await probe(api, tokens.accessToken).then(value => value.account).catch(() => '') : '';
  const saved = await patchGuestAuth(guest.id, { ...tokens, account, authorizedAt: Date.now(), target }, persistPath,
    current => clean(current?.clientId) === clientId && same(current?.clientTarget, target));
  if (saved?.accessToken !== tokens.accessToken) {
    throw new GuestOAuthError('The client credentials changed while you were signing in. Connect again.', 'TARGET_CHANGED');
  }
  return { connected: true, account };
};
export const refreshGuestAccessToken: typeof API.refreshGuestAccessToken = async ({ guest, persistPath }) => {
  if (resolveIntegrationAuth(guest.integration ?? {}) !== 'oauth' || !guest.integration?.oauth) return null;
  const stored = await takeUsableGuestAuth(guest, persistPath);
  const refresh = clean(stored?.refreshToken);
  const { clientId, clientSecret } = client(stored, guest.integration);
  if (!stored || !refresh || !clientId) return null;
  const { target, accessToken } = stored;
  if (!target) throw new Error('Usable OAuth credentials have no target');
  const tokens = await postTokenForm(tokenUrl(target), {
    grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, client_secret: clientSecret,
  });
  const saved = await patchGuestAuth(guest.id, { ...tokens, refreshToken: tokens.refreshToken ?? refresh }, persistPath,
    current => current?.accessToken === accessToken && clean(current?.refreshToken) === refresh && same(current?.target, target));
  return saved?.accessToken === tokens.accessToken ? tokens.accessToken : null;
};
export const clearGuestPendingForTests = () => pending.clear();
