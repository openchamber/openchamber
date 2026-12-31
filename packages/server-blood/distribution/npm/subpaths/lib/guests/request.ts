import { GUEST_REQUEST_RESPONSE_MAX, GUEST_REQUEST_TIMEOUT_MS, resolveIntegrationApi } from '@openchamber/sdk';
import { joinGuestRequestUrl } from '../../guest-request-url.js';
import { dropGuestTokens } from './auth-store.js';
import { resolveHostAccessToken } from './host-session.js';
import { guestAuthorizationHeader, GuestOAuthError, refreshGuestAccessToken, takeUsableGuestAuth } from './oauth.js';
import { readBoundedResponseText } from './response-body.js';
import type * as API from '../../../contracts/lib/guests/request.js';
export { joinGuestRequestUrl };

const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const disconnected = () => new GuestOAuthError('Not connected.', 'DISCONNECTED');
export const proxyGuestRequest: typeof API.proxyGuestRequest = async ({
  guest, trackers = null, persistPath, method, path, query, body,
}) => {
  const api = guest.integration && resolveIntegrationApi(guest.integration);
  if (!api) throw new GuestOAuthError('This guest does not declare an API origin.', 'NO_INTEGRATION');
  if (!methods.has(method)) throw new GuestOAuthError('Unsupported request method.', 'BAD_METHOD');
  const url = joinGuestRequestUrl(api.apiOrigin, path, query);
  if (!url) throw new GuestOAuthError('Request path must stay on the declared apiOrigin.', 'BAD_PATH');
  const host = await resolveHostAccessToken(guest.integration, trackers);
  const stored = host ? null : await takeUsableGuestAuth(guest, persistPath);
  const token = host ?? stored?.accessToken;
  if (!token) throw disconnected();
  const payload = method === 'GET' ? undefined : body;
  const send = (value: string) => fetch(url, {
    method, redirect: 'manual', signal: AbortSignal.timeout(GUEST_REQUEST_TIMEOUT_MS),
    headers: { Accept: 'application/json', Authorization: guestAuthorizationHeader(value, api.authorization),
      ...(payload !== undefined && { 'Content-Type': 'application/json' }) },
    ...(payload !== undefined && { body: payload }),
  });
  let response = await send(token);
  if (response.status === 401) {
    const refreshed = host ? await resolveHostAccessToken(guest.integration, trackers)
      : await refreshGuestAccessToken({ guest, persistPath }).catch(() => null);
    const changed = refreshed && refreshed !== token;
    if (changed) response = await send(refreshed);
    if (response.status === 401) {
      if (!host) await dropGuestTokens(guest.id, persistPath, entry => entry?.accessToken === (changed ? refreshed : token));
      throw disconnected();
    }
  }
  const result = await readBoundedResponseText(response, GUEST_REQUEST_RESPONSE_MAX);
  if (result.tooLarge) {
    throw new GuestOAuthError(`The API answered with more than ${GUEST_REQUEST_RESPONSE_MAX} bytes. Ask for a smaller page.`, 'RESPONSE_TOO_LARGE');
  }
  return { status: response.status, body: result.text };
};
