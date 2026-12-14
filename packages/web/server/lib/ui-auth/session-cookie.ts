import type { IncomingHttpHeaders } from 'node:http';

import { resolveBasePath } from '../shared/base-path.js';
import type { BasePathEnvironment } from '../shared/base-path.js';

export interface SessionCookieRequest {
  headers?: IncomingHttpHeaders;
}

export interface SessionCookieAttributes {
  name: string;
  value: string;
  maxAge: number;
  secure: boolean;
}

export const SESSION_COOKIE_BASE = 'oc_ui_session';

const sessionCookiePath = (env: BasePathEnvironment = process.env): string => resolveBasePath(env) || '/';

const serializeCookie = ({ name, value, maxAge, secure }: SessionCookieAttributes, path: string): string => {
  const attributes = [
    `${name}=${value}`,
    `Path=${path}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ];

  const expires = maxAge === 0
    ? 'Thu, 01 Jan 1970 00:00:00 GMT'
    : new Date(Date.now() + maxAge * 1000).toUTCString();

  attributes.push(`Expires=${expires}`);
  if (secure) attributes.push('Secure');
  return attributes.join('; ');
};

export const buildSessionCookie = (attributes: SessionCookieAttributes, env: BasePathEnvironment = process.env): string =>
  serializeCookie(attributes, sessionCookiePath(env));

export const buildClearedSessionCookies = (
  attributes: Pick<SessionCookieAttributes, 'name' | 'secure'>,
  env: BasePathEnvironment = process.env,
): string[] => {
  const basePath = resolveBasePath(env);
  const cleared = { ...attributes, value: '', maxAge: 0 };
  if (!basePath) return [serializeCookie(cleared, '/')];
  return [serializeCookie(cleared, basePath), serializeCookie(cleared, '/')];
};

const isHostHeader = (value: unknown): value is string => typeof value === 'string';

const forwardedHost = (headers: IncomingHttpHeaders) => {
  const forwarded = headers?.['x-forwarded-host'];
  if (isHostHeader(forwarded) && forwarded.trim().length > 0) {
    return forwarded.split(',')[0]?.trim() ?? '';
  }
  const host = headers?.host;
  return isHostHeader(host) ? host.trim() : '';
};

const hostPort = (host: string) => {
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end === -1) return null;
    const rest = host.slice(end + 1);
    if (!rest.startsWith(':')) return null;
    return /^\d+$/.test(rest.slice(1)) ? rest.slice(1) : null;
  }
  const matches = host.match(/:(\d+)$/);
  return matches ? matches[1] : null;
};

export const sessionCookieNameForRequest = (req: SessionCookieRequest | null | undefined, base = SESSION_COOKIE_BASE) => {
  const host = forwardedHost(req?.headers || {});
  const port = host ? hostPort(host) : null;
  if (!port) return base;
  const portNumber = Number.parseInt(port, 10);
  if (!Number.isFinite(portNumber) || portNumber <= 0) return base;
  return `${base}_${port}`;
};
