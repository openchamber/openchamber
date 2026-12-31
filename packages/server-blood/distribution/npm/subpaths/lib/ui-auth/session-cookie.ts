import { binding } from '../../native.js';
import type { SessionCookieRequest } from '../../../contracts/lib/ui-auth/session-cookie.js';

export const SESSION_COOKIE_BASE = 'oc_ui_session';
const cookie = binding<(host: string, base: string) => string>('http.cookie');

export function sessionCookieNameForRequest(request?: SessionCookieRequest | null, base = SESSION_COOKIE_BASE) {
  const headers = request?.headers;
  const forwarded = headers?.['x-forwarded-host'];
  const host = typeof forwarded === 'string' && forwarded.trim() ? forwarded.split(',')[0] : headers?.host;
  return cookie(typeof host === 'string' ? host.trim() : '', base);
}
