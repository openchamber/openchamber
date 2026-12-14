import { describe, expect, test } from 'bun:test';
import {
  SESSION_COOKIE_BASE,
  buildClearedSessionCookies,
  buildSessionCookie,
  sessionCookieNameForRequest,
} from './session-cookie.js';

const req = (host, forwarded) => ({
  headers: {
    ...(host ? { host } : {}),
    ...(forwarded ? { 'x-forwarded-host': forwarded } : {}),
  },
});

describe('sessionCookieNameForRequest', () => {
  test('keeps the bare base name when the host has no explicit port', () => {
    expect(sessionCookieNameForRequest(req('192.168.0.1'))).toBe(SESSION_COOKIE_BASE);
    expect(sessionCookieNameForRequest(req('example.com'))).toBe(SESSION_COOKIE_BASE);
    expect(sessionCookieNameForRequest(req(''))).toBe(SESSION_COOKIE_BASE);
    expect(sessionCookieNameForRequest(undefined)).toBe(SESSION_COOKIE_BASE);
  });

  test('folds the port into the name so LAN instances on one IP are isolated', () => {
    expect(sessionCookieNameForRequest(req('192.168.0.1:3000'))).toBe('oc_ui_session_3000');
    expect(sessionCookieNameForRequest(req('192.168.0.1:3001'))).toBe('oc_ui_session_3001');
    expect(sessionCookieNameForRequest(req('192.168.0.1:8080'))).toBe('oc_ui_session_8080');
  });

  test('handles IPv6 authorities', () => {
    expect(sessionCookieNameForRequest(req('[::1]:3000'))).toBe('oc_ui_session_3000');
    expect(sessionCookieNameForRequest(req('[::1]'))).toBe(SESSION_COOKIE_BASE);
  });

  test('prefers the forwarded host port over the direct host', () => {
    expect(sessionCookieNameForRequest(req('127.0.0.1:3902', '203.0.113.9:8443')))
      .toBe('oc_ui_session_8443');
  });

  test('ignores malformed or non-numeric ports', () => {
    expect(sessionCookieNameForRequest(req('192.168.0.1:notaport'))).toBe(SESSION_COOKIE_BASE);
  });

  test('honours a custom base name', () => {
    expect(sessionCookieNameForRequest(req('127.0.0.1:3000'), 'my_app')).toBe('my_app_3000');
    expect(sessionCookieNameForRequest(req('127.0.0.1'), 'my_app')).toBe('my_app');
  });

  test('keeps the base name for a missing request or headers', () => {
    expect(sessionCookieNameForRequest(null)).toBe(SESSION_COOKIE_BASE);
    expect(sessionCookieNameForRequest({})).toBe(SESSION_COOKIE_BASE);
  });

  test('falls back to Host for an array-valued forwarded host', () => {
    expect(sessionCookieNameForRequest({
      headers: { host: 'localhost:3000', 'x-forwarded-host': ['example.com:8443'] },
    })).toBe('oc_ui_session_3000');
  });

  test('uses only the first forwarded host, including an empty first entry', () => {
    expect(sessionCookieNameForRequest(req('localhost:3000', 'example.com:8443, proxy:9000')))
      .toBe('oc_ui_session_8443');
    expect(sessionCookieNameForRequest(req('localhost:3000', ', proxy:9000')))
      .toBe(SESSION_COOKIE_BASE);
  });
});

describe('session cookie path', () => {
  const attributes = { name: SESSION_COOKIE_BASE, value: 'token', maxAge: 60_000, secure: true };

  test('uses the origin root without a base path', () => {
    expect(buildSessionCookie(attributes, {})).toContain('Path=/;');

    const cleared = buildClearedSessionCookies({ name: SESSION_COOKIE_BASE, secure: true }, {});
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toContain('Path=/;');
  });

  test('scopes to the configured base path and clears a legacy root cookie', () => {
    const env = { OPENCHAMBER_BASE_PATH: '/openchamber' };
    expect(buildSessionCookie(attributes, env)).toContain('Path=/openchamber;');

    const cleared = buildClearedSessionCookies({ name: SESSION_COOKIE_BASE, secure: true }, env);
    expect(cleared).toHaveLength(2);
    expect(cleared[0]).toContain('Path=/openchamber;');
    expect(cleared[1]).toContain('Path=/;');
    expect(cleared[0]).toContain('Max-Age=0');
    expect(cleared[1]).toContain('Max-Age=0');
  });
});
