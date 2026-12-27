import { describe, expect, test } from 'bun:test';
import { allowsLocalDevOrigins, buildFrameAncestorsPolicy, createRequestSecurityRuntime, isPasswordlessSocketOriginAllowed, resolveClientCorsHeaders } from './request-security.js';

const createRuntime = () => createRequestSecurityRuntime({
  readSettingsFromDiskMigrated: async () => ({}),
});

describe('request security runtime', () => {
  test('allows packaged client origins for remote client transports', async () => {
    const runtime = createRuntime();

    expect(await runtime.isRequestOriginAllowed({
      headers: {
        origin: 'openchamber-ui://app',
        host: '192.168.1.130:1202',
      },
      socket: {},
    })).toBe(true);

    expect(await runtime.isRequestOriginAllowed({
      headers: {
        origin: 'capacitor://localhost',
        host: '192.168.1.130:1202',
      },
      socket: {},
    })).toBe(true);

    // Android Capacitor WebView (androidScheme 'https') reports this origin.
    expect(await runtime.isRequestOriginAllowed({
      headers: {
        origin: 'https://localhost',
        host: '192.168.1.130:1202',
      },
      socket: {},
    })).toBe(true);
  });

  test('rejects unknown origins', async () => {
    const runtime = createRuntime();

    expect(await runtime.isRequestOriginAllowed({
      headers: {
        origin: 'https://evil.example.com',
        host: '192.168.1.130:1202',
      },
      socket: {},
    })).toBe(false);
  });

  test('allows the external host when TLS terminates before an HTTP proxy hop', async () => {
    const runtime = createRuntime();

    expect(await runtime.isRequestOriginAllowed({
      headers: {
        origin: 'https://devchamber.example.com',
        host: 'devchamber.example.com',
        'x-forwarded-proto': 'http',
      },
      socket: {},
    })).toBe(true);
  });

  test('uses the forwarded external host without trusting a different origin', async () => {
    const runtime = createRuntime();
    const request = {
      headers: {
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'devchamber.example.com',
        'x-forwarded-proto': 'http',
      },
      socket: {},
    };

    expect(await runtime.isRequestOriginAllowed({
      ...request,
      headers: { ...request.headers, origin: 'https://devchamber.example.com' },
    })).toBe(true);
    expect(await runtime.isRequestOriginAllowed({
      ...request,
      headers: { ...request.headers, origin: 'https://evil.example.com' },
    })).toBe(false);
  });

  test('reads the slot for the request port when a browser shares jars across LAN ports', () => {
    const runtime = createRuntime();
    // Two instances on one LAN IP: the browser sends BOTH session cookies to
    // either port (browsers key cookie jars on host, not port — issue #2377).
    const req = {
      headers: {
        host: '192.168.0.1:3001',
        cookie: 'oc_ui_session_3000=token-a; oc_ui_session_3001=token-b',
      },
    };
    expect(runtime.getUiSessionTokenFromRequest(req)).toBe('token-b');
  });

  test('never reads another port cookie when this port has none of its own', () => {
    const runtime = createRuntime();
    // Reaching :3001 with only the :3000 cookie in the jar must NOT borrow the
    // other instance's session — it stays unauthenticated for this port.
    const req = {
      headers: { host: '192.168.0.1:3001', cookie: 'oc_ui_session_3000=token-a' },
    };
    expect(runtime.getUiSessionTokenFromRequest(req)).toBeNull();
  });

  test('reads the bare cookie for a host without an explicit port', () => {
    const runtime = createRuntime();
    const req = {
      headers: { host: '192.168.0.1', cookie: 'oc_ui_session=token-bare' },
    };
    expect(runtime.getUiSessionTokenFromRequest(req)).toBe('token-bare');
  });

  test('returns null when no session cookie is present', () => {
    const runtime = createRuntime();
    const req = { headers: { host: '192.168.0.1:3000', cookie: 'theme=dark; oc_url_token=x' } };
    expect(runtime.getUiSessionTokenFromRequest(req)).toBeNull();
  });

  test('believes another loopback port only on a development server', async () => {
    const devPage = { headers: { origin: 'http://127.0.0.1:5180', host: '127.0.0.1:3902' }, socket: {} };
    expect(await createRuntime().isRequestOriginAllowed(devPage)).toBe(false);
    const devRuntime = createRequestSecurityRuntime({ readSettingsFromDiskMigrated: async () => ({}), allowLocalDevOrigins: true });
    expect(await devRuntime.isRequestOriginAllowed(devPage)).toBe(true);

    expect(allowsLocalDevOrigins({})).toBe(false);
    expect(allowsLocalDevOrigins({ OPENCHAMBER_ALLOW_DEV_ORIGINS: '1' })).toBe(true);
    expect(allowsLocalDevOrigins({ OPENCHAMBER_ELECTRON_DEV: '1' })).toBe(true);
  });

  test('a development server trusts the preview host of the built-in browser, and no lookalike', () => {
    const write = (origin) => resolveClientCorsHeaders({ headers: { origin } }, { allowLocalDevOrigins: true });
    expect(write('http://openchamber-preview.localhost:42889')).not.toBeNull();
    expect(write('http://app.localhost:42889')).toBeNull();
    expect(write('http://openchamber-preview.localhost.evil.com:80')).toBeNull();
    expect(write('http://localhost.evil.com:80')).toBeNull();
    expect(write('http://openchamber-previewxlocalhost:80')).toBeNull();
    expect(resolveClientCorsHeaders({ headers: { origin: 'http://openchamber-preview.localhost:42889' } })).toBeNull();
  });

  test('without a UI password, refuses a socket a foreign page opens and keeps non-browser clients', async () => {
    const runtime = createRuntime();
    const allowed = (headers) => isPasswordlessSocketOriginAllowed({ headers, socket: {} }, runtime.isRequestOriginAllowed);

    // Any website open in the browser can aim at the loopback port.
    expect(await allowed({ origin: 'https://evil.example.com', host: '127.0.0.1:3000' })).toBe(false);
    // So can a dev server on another local port.
    expect(await allowed({ origin: 'http://localhost:5173', host: '127.0.0.1:3000' })).toBe(false);
    // The app itself, the desktop shell and the relay host's loopback dial pass.
    expect(await allowed({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })).toBe(true);
    expect(await allowed({ origin: 'openchamber-ui://app', host: '127.0.0.1:3000' })).toBe(true);
    // A client that is not a page sends no origin.
    expect(await allowed({ host: '127.0.0.1:3000' })).toBe(true);
  });

  test('answers every origin check with a promise, on the fast path and the settings path', async () => {
    const runtime = createRuntime();

    const fastPath = runtime.isRequestOriginAllowed({
      headers: { origin: 'openchamber-ui://app', host: '192.168.1.130:1202' },
      socket: {},
    });
    expect(fastPath).toBeInstanceOf(Promise);
    expect(await fastPath).toBe(true);

    const settingsPath = runtime.isRequestOriginAllowed({
      headers: { origin: 'https://dash.example.com', host: '127.0.0.1:3000' },
      socket: {},
    });
    expect(settingsPath).toBeInstanceOf(Promise);
    expect(await settingsPath).toBe(false);
  });

  test('lets only the app, its shells and named embedders frame it', () => {
    expect(buildFrameAncestorsPolicy()).toBe("frame-ancestors 'self' openchamber-ui://app capacitor://localhost https://localhost");
    expect(buildFrameAncestorsPolicy({ allowLocalDevOrigins: true })).toContain('http://127.0.0.1:*');
    expect(buildFrameAncestorsPolicy({ extra: 'https://dash.example.com, *' })).toMatch(/ https:\/\/dash\.example\.com \*$/);
    // Anything that is not a plain origin stays out of the policy.
    expect(buildFrameAncestorsPolicy({ extra: "https://a.test; script-src 'unsafe-inline'" })).not.toContain('script-src');
  });

  test('validates stored origins and preserves candidates when reading settings fails', async () => {
    const request = { headers: { origin: 'https://public.example', host: 'internal:3000' }, socket: {} };
    for (const settings of [null, {}, { publicOrigin: 123 }, { publicOrigin: 'invalid' }]) {
      const runtime = createRequestSecurityRuntime({ readSettingsFromDiskMigrated: async () => settings });
      expect(await runtime.isRequestOriginAllowed(request)).toBe(false);
    }
    const runtime = createRequestSecurityRuntime({
      readSettingsFromDiskMigrated: async () => ({ publicOrigin: ' https://public.example/path ' }),
    });
    expect(await runtime.isRequestOriginAllowed(request)).toBe(true);
    const failed = createRequestSecurityRuntime({
      readSettingsFromDiskMigrated: async () => { throw new Error('unreadable'); },
    });
    expect(await failed.isRequestOriginAllowed({
      headers: { origin: 'http://127.0.0.1:3000', host: 'localhost:3000' },
      socket: {},
    })).toBe(true);
  });

  test('keeps header array handling and malformed cookie escapes', async () => {
    const runtime = createRuntime();
    expect(await runtime.isRequestOriginAllowed({
      headers: { origin: 'https://public.example', 'x-forwarded-host': ['public.example', 'other.example'] },
    })).toBe(true);
    expect(await runtime.isRequestOriginAllowed({ headers: { origin: ['https://public.example'] } })).toBe(false);
    const malformed = runtime.isRequestOriginAllowed({
      headers: { origin: 'https://public.example', 'x-forwarded-host': [] },
    });
    expect(malformed).toBeInstanceOf(Promise);
    await expect(malformed).rejects.toThrow(TypeError);
    expect(runtime.getUiSessionTokenFromRequest({ headers: { cookie: ['oc_ui_session=value'] } })).toBeNull();
    expect(runtime.getUiSessionTokenFromRequest({ headers: { cookie: 'oc_ui_session=%bad' } })).toBe('%bad');
  });

  test('keeps upgrade rejection fallbacks and tolerates socket failures', () => {
    const runtime = createRuntime();
    const writes = [];
    let destroyed = false;
    const socket = {
      destroyed: false,
      write: (value) => writes.push(value),
      destroy: () => { destroyed = true; },
    };
    runtime.rejectWebSocketUpgrade(socket, 503, ' ');
    expect(writes[0]).toContain('HTTP/1.1 503 Bad Request\r\n');
    expect(writes[1].toString()).toBe('Bad Request');
    expect(destroyed).toBe(true);
    destroyed = false;
    socket.write = () => { throw new Error('closed'); };
    runtime.rejectWebSocketUpgrade(socket, 403, 'Denied');
    expect(destroyed).toBe(true);
    socket.destroy = () => { throw new Error('closed'); };
    expect(() => runtime.rejectWebSocketUpgrade(socket, 403, 'Denied')).not.toThrow();
  });
});

describe('client CORS headers', () => {
  const preflight = (origin, requested, options) => resolveClientCorsHeaders({
    headers: { origin, 'access-control-request-headers': requested },
  }, options);

  test('reflects the requested header names for the desktop origin', () => {
    const headers = preflight('openchamber-ui://app', 'content-type, x-token');
    expect(headers['Access-Control-Allow-Origin']).toBe('openchamber-ui://app');
    expect(headers['Access-Control-Allow-Headers']).toBe('content-type, x-token');
    const exposed = headers['Access-Control-Expose-Headers'].split(',').map((h) => h.trim().toLowerCase());
    expect(exposed).toContain('content-length');
    expect(exposed).toContain('content-encoding');
    expect(exposed).toContain('x-openchamber-file-type');
  });

  test('reflects any valid field-name token, with space or tab around commas', () => {
    expect(preflight('openchamber-ui://app', 'x-edge*token')['Access-Control-Allow-Headers']).toBe('x-edge*token');
    expect(preflight('openchamber-ui://app', 'x-a,\tx-b , x-c')['Access-Control-Allow-Headers']).toBe('x-a, x-b, x-c');
  });

  test('keeps the fixed header list for the mobile origins', () => {
    for (const origin of ['capacitor://localhost', 'https://localhost']) {
      const headers = preflight(origin, 'x-token,x-openchamber-machine-head,x-openchamber-settings-global');
      expect(headers['Access-Control-Allow-Headers'].toLowerCase()).toContain('x-openchamber-settings-global');
      expect(headers['Access-Control-Allow-Headers'].toLowerCase()).toContain('x-openchamber-machine-head');
      expect(headers['Access-Control-Allow-Headers'].toLowerCase()).toContain('x-openchamber-font-name');
      expect(headers['Access-Control-Allow-Origin']).toBe(origin);
      expect(headers['Access-Control-Allow-Headers']).not.toContain('x-token');
      expect(headers['Access-Control-Allow-Headers']).toContain('Authorization');
    }
  });

  test('keeps the fixed header list for http://localhost and local dev origins', () => {
    const localhost = preflight('http://localhost', 'x-openchamber-relay-connection');
    expect(localhost['Access-Control-Allow-Headers']).not.toContain('x-openchamber-relay-connection');
    expect(localhost['Access-Control-Allow-Headers']).toContain('Authorization');

    const dev = preflight('http://localhost:5180', 'x-token', { allowLocalDevOrigins: true });
    expect(dev['Access-Control-Allow-Origin']).toBe('http://localhost:5180');
    expect(dev['Access-Control-Allow-Headers']).not.toContain('x-token');
    expect(dev['Access-Control-Allow-Headers'].toLowerCase()).toContain('x-openchamber-font-name');
  });

  test('falls back to the fixed list when nothing or something malformed is requested', () => {
    expect(preflight('openchamber-ui://app')['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(preflight('openchamber-ui://app', 'x-a\r\nSet-Cookie: b')['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(preflight('openchamber-ui://app', '*')['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(preflight('openchamber-ui://app', 'x-token, *')['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(preflight('openchamber-ui://app', '')['Access-Control-Allow-Headers']).toContain('Authorization');
    for (const whitespace of ['x-a,\vx-b', 'x-a,\fx-b', 'x-a ,x-b', 'x-a,\nx-b', 'x-a,,x-b']) {
      expect(preflight('openchamber-ui://app', whitespace)['Access-Control-Allow-Headers']).toContain('Authorization');
    }
  });

  test('allows no CORS headers for other origins', () => {
    expect(preflight('https://example.com', 'x-token')).toBeNull();
    expect(preflight('http://localhost:5180', 'x-token')).toBeNull();
    expect(preflight(undefined)).toBeNull();
  });
});
