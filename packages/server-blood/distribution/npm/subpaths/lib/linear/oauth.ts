import { createHash, randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import { getLinearClientId, getLinearClientSecret, getLinearBrokerUrl, getLinearRedirectUri, getLinearScopes } from './auth.js';
import { isPlainObject, readTrimmedString as trim } from './parse.js';
import type * as API from '../../../contracts/lib/linear/oauth.js';
export type { LinearTokens, LinearAuthorization } from '../../../contracts/lib/linear/oauth.js';

type TokenResponse = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; token_type?: unknown; scope?: unknown; error?: unknown; error_description?: unknown };
type Receipt = NonNullable<API.LinearAuthorization['brokerReceipt']>;
type Pending = { verifier: string; origin: 'web' | 'desktop'; expiresAt: number; redirectUri: string; receipt?: Receipt };
const sessions = new Map<string, Pending>();
const polls = new Map<string, Promise<API.LinearAuthorization | null>>();
const tokens = binding<(data: TokenResponse | null, ok: boolean, status: number, now: number) => API.LinearTokens>('linear.tokens');
const callback = binding<(input: Parameters<typeof API.consumeAuthorizationCallback>[0], sessions: Map<string, Pending>) => {
  form: Record<string, string>; state: string; origin: Pending['origin'];
}>('linear.callback');
function failure(message: string, code = 'LINEAR_BROKER_FAILED') {
  return Object.assign(new Error(message), { name: 'LinearOAuthError', code });
}
function prune() {
  const now = Date.now();
  for (const [state, entry] of sessions) if (entry.expiresAt <= now) sessions.delete(state);
}
const random = () => randomBytes(32).toString('base64url');
async function exchange(form: Record<string, string>) {
  const secret = getLinearClientSecret();
  const body = new URLSearchParams({ ...form, client_id: getLinearClientId() });
  if (secret) body.set('client_secret', secret);
  const response = await fetch('https://api.linear.app/oauth/token', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(),
  });
  const data: unknown = await response.json().catch(() => null);
  return tokens(isPlainObject(data) ? data : null, response.ok, response.status, Date.now());
}
function send({ url, state, claimSecret }: Receipt, action: string) {
  return fetch(`${url}/${action}`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, claimSecret }) });
}
async function read(response: Response, message: string) {
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = isPlainObject(value) && trim(value.error);
    throw Object.assign(failure(detail || `${message} (${response.status})`), { status: response.status });
  }
  if (!isPlainObject(value)) throw failure(`${message}: invalid response`);
  return value;
}
export const startAuthorization: typeof API.startAuthorization = async ({ origin } = {}) => {
  const client = getLinearClientId();
  if (!client) throw failure('Linear OAuth client not configured. Set OPENCHAMBER_LINEAR_CLIENT_ID.', 'LINEAR_CLIENT_ID_MISSING');
  prune();
  const verifier = random();
  const state = random();
  const url = getLinearBrokerUrl();
  const redirectUri = getLinearRedirectUri();
  let receipt: Receipt | undefined;
  if (redirectUri === `${url}/callback`) {
    receipt = { state, url, claimSecret: random() };
    const data = await read(await send(receipt, 'start'), 'Could not start Linear authorization broker');
    if (trim(data.redirectUri) !== redirectUri) throw failure('Linear authorization broker returned an unexpected callback URL');
  }
  const scope = getLinearScopes();
  sessions.set(state, { verifier, origin: origin === 'desktop' ? origin : 'web', receipt, redirectUri, expiresAt: Date.now() + 600000 });
  const params = new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: redirectUri, scope, state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', actor: 'user', prompt: 'consent' });
  return { authorizationUrl: `https://linear.app/oauth/authorize?${params}`, expiresIn: 600, scope };
};
export const consumeAuthorizationCallback: typeof API.consumeAuthorizationCallback = async input => {
  prune();
  const { state, origin, form } = callback(input, sessions);
  try {
    const result = await exchange(form);
    sessions.delete(state);
    return { ...result, origin };
  } catch (error) {
    if (error instanceof Error) Object.assign(error, { origin });
    throw error;
  }
};
async function poll(receipt: Receipt) {
  const response = await send(receipt, 'poll');
  if (response.status === 202) return null;
  const data = await read(response, 'Could not read Linear authorization result');
  const { state } = receipt;
  switch (trim(data.status)) {
    case 'complete': return { ...await consumeAuthorizationCallback({ state, code: data.code }), brokerReceipt: receipt };
    case 'failed': return consumeAuthorizationCallback({ state, error: data.error, errorDescription: data.errorDescription });
    default: throw failure('Linear authorization broker returned an unexpected result');
  }
}
export const pollAuthorizationBroker: typeof API.pollAuthorizationBroker = async () => {
  prune();
  for (const [state, { receipt }] of sessions) {
    if (!receipt) continue;
    const pending = polls.get(state) ?? poll(receipt).finally(() => polls.delete(state));
    polls.set(state, pending);
    const result = await pending;
    if (result) return result;
  }
  return null;
};
export const completeAuthorizationBroker: typeof API.completeAuthorizationBroker = async receipt => {
  if (!receipt?.url || !receipt.state || !receipt.claimSecret) return false;
  const response = await send(receipt, 'complete');
  if (!response.ok) throw failure(`Could not acknowledge Linear authorization result (${response.status})`);
  return true;
};
export const refreshAccessToken: typeof API.refreshAccessToken = async value => {
  const token = trim(value);
  if (!token) throw failure('refresh_token is required', 'MISSING_REFRESH_TOKEN');
  return exchange({ grant_type: 'refresh_token', refresh_token: token });
};
export const revokeToken: typeof API.revokeToken = async (value, hint) => {
  const token = trim(value);
  if (!token) return false;
  const body = new URLSearchParams({ token });
  if (hint === 'access_token' || hint === 'refresh_token') body.set('token_type_hint', hint);
  try {
    return (await fetch('https://api.linear.app/oauth/revoke', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })).status === 200;
  } catch { return false; }
};
export function clearPendingAuthorizationsForTests() { sessions.clear(); polls.clear(); }
