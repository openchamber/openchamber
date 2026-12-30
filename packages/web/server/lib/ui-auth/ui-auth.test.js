import { afterAll, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { hashUiPassword, verifyUiPasswordHash } from './ui-password-hash.js';
import { resolveStartupUiPassword } from './ui-password-file.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ui-auth-test-'));
process.env.OPENCHAMBER_DATA_DIR = dataDir;

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const loadCreateUiAuth = async () => {
  const module = await import('./ui-auth.js');
  return module.createUiAuth;
};

const createResponse = () => {
  let statusCode = 200;
  let body = null;
  const headers = new Map();
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    end(payload) {
      body = JSON.parse(payload);
      return this;
    },
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
  };
};

describe('ui auth client credential seam', () => {
  it('preserves upgrade cookie handling with a null response', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth();
    try {
      const req = { headers: { host: 'localhost:3000', upgrade: 'websocket' } };
      await expect(auth.ensureSessionToken(req, null)).rejects.toThrow("Cannot read properties of null (reading 'setHeader')");
      req.headers.cookie = 'oc_ui_session_3000=existing';
      expect(await auth.ensureSessionToken(req, null)).toBe('existing');
    } finally {
      auth.dispose();
    }
  });

  it('accepts upgrade bearer credentials without a response', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      clientAuthController: {
        authenticateBearerToken: async () => ({ ok: true, clientId: 'device-1' }),
      },
    });
    try {
      expect(await auth.ensureSessionToken({ headers: { authorization: 'Bearer client-token', upgrade: 'websocket' } }, null)).toBe('client:device-1');
    } finally {
      auth.dispose();
    }
  });

  it('accepts bearer client credentials when UI password auth is enabled', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      password: 'secret',
      clientAuthController: {
        authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
      },
    });

    const req = { method: 'GET', headers: { authorization: 'Bearer client-token' } };
    const res = createResponse();
    let called = false;

    await auth.requireAuth(req, res, () => {
      called = true;
    });

    expect(called).toBe(true);
    expect(await auth.ensureSessionToken(req, res)).toBe('client:device-1');
    expect(await auth.resolveAuthContext(req, res, { allowUrlToken: false })).toMatchObject({
      type: 'client',
      clientId: 'device-1',
      token: 'client:device-1',
    });
  });

  it('does not accept bearer client credentials for UI-session-only auth', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      password: 'secret',
      clientAuthController: {
        authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
      },
    });

    const clientReq = { method: 'GET', path: '/api/client-auth/clients', headers: { authorization: 'Bearer client-token' } };
    const clientRes = createResponse();
    let clientCalled = false;
    await auth.requireSessionAuth(clientReq, clientRes, () => {
      clientCalled = true;
    });
    expect(clientCalled).toBe(false);
    expect(clientRes.statusCode).toBe(401);

    const loginReq = { method: 'POST', headers: {}, body: { password: 'secret' } };
    const loginRes = createResponse();
    await auth.handleSessionCreate(loginReq, loginRes);
    const sessionCookie = String(loginRes.getHeader('set-cookie') || '').split(';', 1)[0];
    expect(sessionCookie.startsWith('oc_ui_session=')).toBe(true);

    const sessionReq = { method: 'GET', path: '/api/client-auth/clients', headers: { cookie: sessionCookie } };
    const sessionRes = createResponse();
    let sessionCalled = false;
    await auth.requireSessionAuth(sessionReq, sessionRes, () => {
      sessionCalled = true;
    });
    expect(sessionCalled).toBe(true);
  });

  it('can require bearer client credentials when UI password is disabled', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      requireClientAuth: true,
      clientAuthController: {
        authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, sessionToken: 'remote-session' } : null,
      },
    });

    const allowedReq = { method: 'GET', headers: { authorization: 'Bearer client-token' } };
    const allowedRes = createResponse();
    let called = false;
    await auth.requireAuth(allowedReq, allowedRes, () => {
      called = true;
    });
    expect(called).toBe(true);
    expect(await auth.ensureSessionToken(allowedReq, allowedRes)).toBe('client:remote-session');

    const deniedReq = { method: 'GET', headers: {} };
    const deniedRes = createResponse();
    await auth.requireAuth(deniedReq, deniedRes, () => {});
    expect(deniedRes.statusCode).toBe(401);
    expect(deniedRes.body).toEqual({ error: 'Client authentication required', locked: true, clientAuthRequired: true });
  });

  describe('relay requests without a UI password', () => {
    const relayRequest = (headers = {}) => {
      const req = { method: 'GET', url: '/api/config', headers: { ...headers, ...relayProofHeaders() } };
      consumeRelayProof(req);
      return req;
    };
    const createRelayAuth = async () => {
      const createUiAuth = await loadCreateUiAuth();
      return createUiAuth({
        clientAuthController: {
          authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
        },
      });
    };

    it('rejects a relay request with no, an invalid, or a cookie-only credential', async () => {
      const auth = await createRelayAuth();
      for (const headers of [{}, { authorization: 'Bearer invalid-token' }, { cookie: 'oc_ui_session=forged' }]) {
        const req = relayRequest(headers);
        const res = createResponse();
        let called = false;
        await auth.requireAuth(req, res, () => { called = true; });
        expect(called).toBe(false);
        expect(res.statusCode).toBe(401);
        expect(await auth.resolveAuthContext(relayRequest(headers), createResponse())).toBeNull();
        expect(await auth.ensureSessionToken(relayRequest(headers), createResponse())).toBeNull();
        const statusRes = createResponse();
        await auth.handleSessionStatus(relayRequest(headers), statusRes);
        expect(statusRes.statusCode).toBe(401);
        const tokenRes = createResponse();
        await auth.handleUrlAuthToken(Object.assign(relayRequest(headers), { body: {} }), tokenRes);
        expect(tokenRes.statusCode).toBe(401);
      }
      const sessionRes = createResponse();
      let sessionCalled = false;
      await auth.requireSessionAuth(relayRequest({ authorization: 'Bearer client-token' }), sessionRes, () => { sessionCalled = true; });
      expect(sessionCalled).toBe(false);
      expect(sessionRes.statusCode).toBe(401);
    });

    it('accepts a relay request with a valid device token', async () => {
      const auth = await createRelayAuth();
      let called = false;
      await auth.requireAuth(relayRequest({ authorization: 'Bearer client-token' }), createResponse(), () => { called = true; });
      expect(called).toBe(true);
      const context = await auth.resolveAuthContext(relayRequest({ authorization: 'Bearer client-token' }), createResponse());
      expect(context?.type).toBe('client');
    });

    it('keeps local passwordless requests open', async () => {
      const auth = await createRelayAuth();
      let called = false;
      await auth.requireAuth({ method: 'GET', headers: {} }, createResponse(), () => { called = true; });
      expect(called).toBe(true);
      expect((await auth.resolveAuthContext({ method: 'GET', headers: {} }, createResponse()))?.type).toBe('session');
    });
  });

  it('reports authenticated client session status with bearer credentials', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      password: 'secret',
      clientAuthController: {
        authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
      },
    });
    const req = { method: 'GET', headers: { authorization: 'Bearer client-token' } };
    const res = createResponse();

    await auth.handleSessionStatus(req, res);

    expect(res.body).toEqual({ authenticated: true, scope: 'client' });
  });

  it('exchanges bearer credentials for short-lived URL auth tokens', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({
      password: 'secret',
      clientAuthController: {
        authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
      },
    });

    const oldQueryReq = { method: 'GET', path: '/api/config/settings', url: '/api/config/settings?oc_client_token=client-token', headers: { accept: 'application/json' } };
    const oldQueryRes = createResponse();
    let oldQueryCalled = false;
    await auth.requireAuth(oldQueryReq, oldQueryRes, () => {
      oldQueryCalled = true;
    });
    expect(oldQueryCalled).toBe(false);
    expect(oldQueryRes.statusCode).toBe(401);

    const mintReq = { method: 'POST', path: '/auth/url-token', headers: { authorization: 'Bearer client-token', accept: 'application/json' } };
    const mintRes = createResponse();
    await auth.handleUrlAuthToken(mintReq, mintRes);
    expect(typeof mintRes.body.token).toBe('string');
    expect(mintRes.body.token.startsWith('oc_url_')).toBe(true);
    expect(mintRes.body.expiresAt).toBeGreaterThan(Date.now());
    expect(mintRes.body.expiresIn).toBe(60_000);
    expect(mintRes.getHeader('cache-control')).toBe('no-store');

    const urlToken = mintRes.body.token;
    const urlReq = { method: 'GET', path: '/api/fs/raw', url: `/api/fs/raw?path=%2Ftmp%2Fimage.png&oc_url_token=${encodeURIComponent(urlToken)}`, headers: {} };
    const urlRes = createResponse();
    let urlCalled = false;
    await auth.requireAuth(urlReq, urlRes, () => {
      urlCalled = true;
    });
    expect(urlCalled).toBe(true);
    expect(await auth.ensureSessionToken(urlReq, urlRes)).toBe('client:device-1');
    expect(await auth.resolveAuthContext(urlReq, urlRes, { allowUrlToken: false })).toBe(null);

    // The session URL token no longer opens file previews: a preview page can
    // read its own URL, so it gets a narrow fs grant instead (see fs routes).
    for (const denied of [
      { method: 'GET', path: '/api/fs/serve/tmp/index.html', url: `/api/fs/serve/tmp/index.html?oc_url_token=${encodeURIComponent(urlToken)}`, headers: {} },
      { method: 'GET', path: '/api/fs/preview/grant/tmp/index.html', url: `/api/fs/preview/grant/tmp/index.html?oc_url_token=${encodeURIComponent(urlToken)}`, headers: {} },
    ]) {
      const deniedRes = createResponse();
      let deniedCalled = false;
      await auth.requireAuth(denied, deniedRes, () => {
        deniedCalled = true;
      });
      expect(deniedCalled).toBe(false);
      expect(deniedRes.statusCode).toBe(401);
    }

    const mountedRawReq = {
      method: 'GET',
      baseUrl: '/api',
      path: '/fs/raw',
      originalUrl: `/api/fs/raw?path=%2Ftmp%2Fimage.png&oc_url_token=${encodeURIComponent(urlToken)}`,
      url: `/fs/raw?path=%2Ftmp%2Fimage.png&oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: {},
    };
    const mountedRawRes = createResponse();
    let mountedRawCalled = false;
    await auth.requireAuth(mountedRawReq, mountedRawRes, () => {
      mountedRawCalled = true;
    });
    expect(mountedRawCalled).toBe(true);

    const guestReq = { method: 'GET', path: '/api/guests/hello/panel/index.html', url: `/api/guests/hello/panel/index.html?oc_url_token=${encodeURIComponent(urlToken)}`, headers: {} };
    const guestRes = createResponse();
    let guestCalled = false;
    await auth.requireAuth(guestReq, guestRes, () => {
      guestCalled = true;
    });
    expect(guestCalled).toBe(true);

    // A guest-scoped token opens only that guest's files. It is the token a
    // sandboxed guest page can read from its own URL, so it must fail on every
    // system path and on another guest's files.
    const guestMintReq = { method: 'POST', path: '/auth/url-token', query: { scope: 'guest:hello' }, headers: { authorization: 'Bearer client-token', accept: 'application/json' } };
    const guestMintRes = createResponse();
    await auth.handleUrlAuthToken(guestMintReq, guestMintRes);
    const guestToken = guestMintRes.body.token;
    expect(typeof guestToken).toBe('string');
    const guestScopedReq = { method: 'GET', path: '/api/guests/hello/panel/main.js', url: `/api/guests/hello/panel/main.js?oc_url_token=${encodeURIComponent(guestToken)}`, headers: {} };
    let guestScopedCalled = false;
    await auth.requireAuth(guestScopedReq, createResponse(), () => {
      guestScopedCalled = true;
    });
    expect(guestScopedCalled).toBe(true);
    for (const forbidden of [
      { method: 'GET', path: '/api/fs/raw', url: `/api/fs/raw?path=%2Ftmp%2Fimage.png&oc_url_token=${encodeURIComponent(guestToken)}` },
      { method: 'GET', path: '/api/event', url: `/api/event?oc_url_token=${encodeURIComponent(guestToken)}` },
      { method: 'GET', path: '/api/guests/other/panel/main.js', url: `/api/guests/other/panel/main.js?oc_url_token=${encodeURIComponent(guestToken)}` },
      { method: 'GET', path: '/api/guests', url: `/api/guests?oc_url_token=${encodeURIComponent(guestToken)}` },
      // A route named like the guest (`/api/guests/marks` for a guest `marks`) is not one of its files.
      { method: 'GET', path: '/api/guests/hello', url: `/api/guests/hello?oc_url_token=${encodeURIComponent(guestToken)}` },
    ]) {
      const forbiddenRes = createResponse();
      let forbiddenCalled = false;
      await auth.requireAuth({ ...forbidden, headers: {} }, forbiddenRes, () => {
        forbiddenCalled = true;
      });
      expect(forbiddenCalled).toBe(false);
      expect(forbiddenRes.statusCode).toBe(401);
    }
    const badScopeRes = createResponse();
    await auth.handleUrlAuthToken({ ...guestMintReq, query: { scope: 'admin' } }, badScopeRes);
    expect(badScopeRes.statusCode).toBe(400);

    const dictationWsReq = {
      method: 'GET',
      path: '/api/dictation/ws',
      url: `/api/dictation/ws?oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { upgrade: 'websocket' },
    };
    expect(await auth.ensureSessionToken(dictationWsReq, null)).toBe('client:device-1');

    // An extension surface socket takes the session-wide URL token, never a
    // guest-scoped one: it carries the user's pointer and keyboard.
    const surfaceWsReq = {
      method: 'GET',
      path: '/api/guests/server-chrome/surface/ws',
      url: `/api/guests/server-chrome/surface/ws?oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { upgrade: 'websocket' },
    };
    expect(await auth.ensureSessionToken(surfaceWsReq, null)).toBe('client:device-1');
    expect(await auth.ensureSessionToken({ ...surfaceWsReq, url: `/api/guests/server-chrome/surface/ws?oc_url_token=${encodeURIComponent(guestToken)}` }, null)).toBe(null);
    expect(await auth.ensureSessionToken({
      ...surfaceWsReq,
      path: '/api/guests/server-chrome/surface/ws/extra',
      url: `/api/guests/server-chrome/surface/ws/extra?oc_url_token=${encodeURIComponent(urlToken)}`,
    }, null)).toBe(null);

    const devTunnelWsReq = {
      method: 'GET',
      path: '/api/dev-tunnel',
      url: `/api/dev-tunnel?port=4322&oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { upgrade: 'websocket' },
    };
    expect(await auth.ensureSessionToken(devTunnelWsReq, null)).toBe('client:device-1');

    // The sockets and the raw file of an isolated space, by path shape, and nothing else under the prefix.
    for (const socket of ['terminal/ws', 'dev-tunnel', 'event/ws', 'global/event/ws']) {
      const spaceWsReq = {
        method: 'GET',
        path: `/api/spaces/a1b2c3d4e5f6/${socket}`,
        url: `/api/spaces/a1b2c3d4e5f6/${socket}?oc_url_token=${encodeURIComponent(urlToken)}`,
        headers: { upgrade: 'websocket' },
      };
      expect(await auth.ensureSessionToken(spaceWsReq, null)).toBe('client:device-1');
    }
    expect(await auth.ensureSessionToken({
      method: 'GET',
      path: '/api/spaces/a1b2c3d4e5f6/dictation/ws',
      url: `/api/spaces/a1b2c3d4e5f6/dictation/ws?oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { upgrade: 'websocket' },
    }, null)).toBe(null);
    expect(await auth.ensureSessionToken({
      method: 'GET',
      path: '/api/spaces/a1b2c3d4e5f6/fs/raw',
      url: `/api/spaces/a1b2c3d4e5f6/fs/raw?path=x.png&oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { accept: 'image/png' },
    }, null)).toBe('client:device-1');
    // A provider's uploads take the URL token only where its descriptor says it serves uploads.
    const uploadOf = (provider) => ({
      method: 'GET',
      path: `/api/source-control/${provider}/uploads/abc/clip.png`,
      url: `/api/source-control/${provider}/uploads/abc/clip.png?owner=o&repo=r&oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { accept: 'image/png' },
    });
    expect(await auth.ensureSessionToken(uploadOf('gitlab'), null)).toBe('client:device-1');
    expect(await auth.ensureSessionToken(uploadOf('github'), null)).toBe('client:device-1');
    expect(await auth.ensureSessionToken(uploadOf('gitea'), null)).toBe(null);
    expect(await auth.ensureSessionToken({
      method: 'GET',
      path: '/api/spaces/a1b2c3d4e5f6/session',
      url: `/api/spaces/a1b2c3d4e5f6/session?oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { accept: 'application/json' },
    }, null)).toBe(null);

    const devTunnelSubpathWsReq = {
      method: 'GET',
      path: '/api/dev-tunnel/private',
      url: `/api/dev-tunnel/private?port=4322&oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { upgrade: 'websocket' },
    };
    expect(await auth.ensureSessionToken(devTunnelSubpathWsReq, null)).toBe(null);

    const dictationHttpReq = {
      method: 'GET',
      path: '/api/dictation/ws',
      url: `/api/dictation/ws?oc_url_token=${encodeURIComponent(urlToken)}`,
      headers: { accept: 'application/json' },
    };
    const dictationHttpRes = createResponse();
    let dictationHttpCalled = false;
    await auth.requireAuth(dictationHttpReq, dictationHttpRes, () => {
      dictationHttpCalled = true;
    });
    expect(dictationHttpCalled).toBe(false);
    expect(dictationHttpRes.statusCode).toBe(401);

    const arbitraryGetReq = { method: 'GET', path: '/api/config/settings', url: `/api/config/settings?oc_url_token=${encodeURIComponent(urlToken)}`, headers: { accept: 'application/json' } };
    const arbitraryGetRes = createResponse();
    let arbitraryGetCalled = false;
    await auth.requireAuth(arbitraryGetReq, arbitraryGetRes, () => {
      arbitraryGetCalled = true;
    });
    expect(arbitraryGetCalled).toBe(false);
    expect(arbitraryGetRes.statusCode).toBe(401);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const writeReq = { method, path: '/api/fs/raw', url: `/api/fs/raw?path=%2Ftmp%2Fimage.png&oc_url_token=${encodeURIComponent(urlToken)}`, headers: { accept: 'application/json' } };
      const writeRes = createResponse();
      let writeCalled = false;
      await auth.requireAuth(writeReq, writeRes, () => {
        writeCalled = true;
      });
      expect(writeCalled).toBe(false);
      expect(writeRes.statusCode).toBe(401);
    }
  });

  it('issues desktop client tokens with the UI session expiry', async () => {
    const createUiAuth = await loadCreateUiAuth();
    let createClientInput = null;
    const auth = createUiAuth({
      password: 'secret',
      sessionTtlMs: 123_000,
      getServerId: async () => 'server-1',
      clientAuthController: {
        createClient: async (input) => {
          createClientInput = input;
          return {
            token: 'client-token',
            client: {
              id: 'device-1',
              label: input.label ?? input.fallbackLabel,
              createdAt: new Date().toISOString(),
              lastUsedAt: null,
              revokedAt: null,
              expiresAt: input.expiresAt,
            },
          };
        },
      },
    });

    const before = Date.now();
    const req = {
      method: 'POST',
      headers: {},
      body: {
        password: 'secret',
        issueClientToken: true,
        clientLabel: 'OpenChamber Desktop',
      },
    };
    const res = createResponse();

    await auth.handleSessionCreate(req, res);

    expect(res.body.clientToken).toBe('client-token');
    expect(res.body.serverId).toBe('server-1');
    expect(createClientInput.fallbackLabel).toBe('OpenChamber Desktop');
    const expiresAt = Date.parse(createClientInput.expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 122_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 124_000);
  });

  it('gives a trusted device the trusted session lifetime', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret', sessionTtlMs: 60_000, trustedSessionTtlMs: 3_600_000 });
    const maxAgeFor = async (trustDevice) => {
      const res = createResponse();
      await auth.handleSessionCreate({ method: 'POST', headers: {}, body: { password: 'secret', trustDevice } }, res);
      return String(res.getHeader('set-cookie')).match(/Max-Age=(\d+)/i)?.[1];
    };
    expect(await maxAgeFor(false)).toBe('60');
    expect(await maxAgeFor(true)).toBe('3600');
  });

  it('reads session lifetimes from the environment', async () => {
    const { readSessionTtlMs } = await import('./ui-auth.js');
    expect(readSessionTtlMs('24', 1000, 5)).toBe(24_000);
    expect(readSessionTtlMs(' 0.5 ', 1000, 5)).toBe(500);
    for (const invalid of [undefined, '', 'abc', '0', '-3']) {
      expect(readSessionTtlMs(invalid, 1000, 5)).toBe(5);
    }
  });
});

describe('hashed UI password configuration', () => {
  const login = async (auth, password) => {
    const req = { method: 'POST', headers: {}, body: { password } };
    const res = createResponse();
    await auth.handleSessionCreate(req, res);
    return res;
  };

  it('verifies sign-in candidates against a configured salted hash', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const configuredHash = hashUiPassword('correct horse battery staple', { N: 1024 });
    const auth = createUiAuth({ password: configuredHash });
    try {
      const accepted = await login(auth, 'correct horse battery staple');
      expect(accepted.statusCode).toBe(200);
      expect(String(accepted.getHeader('set-cookie'))).toMatch(/^oc_ui_session=/);

      expect((await login(auth, 'wrong password')).statusCode).toBe(401);
      expect((await login(auth, configuredHash)).statusCode).toBe(401);
    } finally {
      auth.dispose();
    }
  });

  it('rejects a malformed configured hash at creation instead of treating it as plaintext', async () => {
    const createUiAuth = await loadCreateUiAuth();
    expect(() => createUiAuth({ password: '$scrypt$ln=10,r=8,p=1$not-valid-base64!' }))
      .toThrow(/Invalid UI password hash/);
  });

  it('signs in with a hash loaded from the mounted password file', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const dir = fs.mkdtempSync(path.join(dataDir, 'password-file-'));
    const passwordFile = path.join(dir, 'password');
    const configuredHash = hashUiPassword('mounted-password', { N: 1024 });
    expect(verifyUiPasswordHash('mounted-password', configuredHash)).toBe(true);
    fs.writeFileSync(passwordFile, `${configuredHash}\r\n`);
    const password = await resolveStartupUiPassword({ uiPasswordFile: passwordFile }, undefined);
    const auth = createUiAuth({ password });
    try {
      expect((await login(auth, 'mounted-password')).statusCode).toBe(200);
      expect((await login(auth, 'wrong')).statusCode).toBe(401);
    } finally {
      auth.dispose();
    }
  });
});

// issue #2377: browsers key cookie jars on host only, so two instances on one
// LAN IP (different ports) collided on `oc_ui_session`. Cookies are now scoped
// by the request port so each instance owns its own slot.
describe('ui auth port-scoped session cookies (issue #2377)', () => {
  const loginHost = async (auth, host) => {
    const req = { method: 'POST', headers: { host }, body: { password: 'secret' } };
    const res = createResponse();
    await auth.handleSessionCreate(req, res);
    return String(res.getHeader('set-cookie') || '').split(';', 1)[0];
  };

  it('names the issued cookie with the request port', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });

    const issued = await loginHost(auth, '192.168.0.1:3000');
    expect(issued).toMatch(/^oc_ui_session_3000=/);
    expect(issued.length).toBeGreaterThan('oc_ui_session_3000='.length);
  });

  it('keeps the bare cookie name when the host has no explicit port', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });

    expect(await loginHost(auth, '192.168.0.1')).toMatch(/^oc_ui_session=/);
  });

  it('reads the slot for the request port and ignores another port cookie', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });

    // Valid token issued against :3000.
    const portCookie = await loginHost(auth, '192.168.0.1:3000');
    const validToken = portCookie.slice('oc_ui_session_3000='.length);

    // A request that lands on :3001 must read the :3001 slot, NOT the :3000 one,
    // even though the browser ships both cookies to either port.
    const wrongSlot = {
      method: 'GET',
      headers: { host: '192.168.0.1:3001', cookie: `oc_ui_session_3000=${validToken}; oc_ui_session_3001=stale` },
    };
    const wrongRes = createResponse();
    await auth.handleSessionStatus(wrongSlot, wrongRes);
    expect(wrongRes.body.authenticated).toBe(false);

    // The same token read on its own port authenticates.
    const rightSlot = {
      method: 'GET',
      headers: { host: '192.168.0.1:3000', cookie: `oc_ui_session_3000=${validToken}` },
    };
    const rightRes = createResponse();
    await auth.handleSessionStatus(rightSlot, rightRes);
    expect(rightRes.body.authenticated).toBe(true);
  });
});

describe('ui auth login rate limit', () => {
  it('keys failed logins on the connection, not on a client-chosen X-Forwarded-For', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });
    const attempt = async (index) => {
      // A rotated header is a deliberate spoof: without a trusted proxy in
      // front, Express leaves req.ip at the socket address.
      const req = {
        method: 'POST',
        ip: '198.51.100.7',
        headers: { host: '127.0.0.1:3000', 'x-forwarded-for': `203.0.113.${index}` },
        body: { password: 'wrong' },
      };
      const res = createResponse();
      await auth.handleSessionCreate(req, res);
      return res.statusCode;
    };

    const statuses = [];
    for (let index = 0; index < 12; index += 1) {
      statuses.push(await attempt(index));
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('keeps one budget per private LAN peer when X-Forwarded-For rotates', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });
    const attempt = async (index) => {
      const forwardedFor = `203.0.113.${index + 1}`;
      const req = {
        method: 'POST',
        ip: forwardedFor,
        socket: { remoteAddress: '::ffff:192.168.1.50' },
        headers: { host: '127.0.0.1:3000', 'x-forwarded-for': forwardedFor },
        body: { password: '' },
      };
      const res = createResponse();
      await auth.handleSessionCreate(req, res);
      return res.statusCode;
    };

    const statuses = [];
    for (let index = 0; index < 12; index += 1) {
      statuses.push(await attempt(index));
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('keeps separate budgets per forwarded client for a loopback peer', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });
    const attempt = async (forwardedFor) => {
      const req = {
        method: 'POST',
        ip: forwardedFor,
        socket: { remoteAddress: '127.0.0.1' },
        headers: { host: '127.0.0.1:3000', 'x-forwarded-for': forwardedFor },
        body: { password: '' },
      };
      const res = createResponse();
      await auth.handleSessionCreate(req, res);
      return res;
    };

    for (let index = 0; index < 10; index += 1) {
      expect((await attempt('203.0.113.201')).statusCode).toBe(401);
    }
    expect((await attempt('203.0.113.201')).statusCode).toBe(429);
    expect((await attempt('203.0.113.202')).statusCode).toBe(401);
  });

  it('keeps one budget per direct link-local peer when X-Forwarded-For rotates', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });
    const attempt = async (index) => {
      const forwardedFor = `203.0.113.${index + 1}`;
      const req = {
        method: 'POST',
        ip: forwardedFor,
        socket: { remoteAddress: 'fe80::1' },
        headers: { host: '127.0.0.1:3000', 'x-forwarded-for': forwardedFor },
        body: { password: '' },
      };
      const res = createResponse();
      await auth.handleSessionCreate(req, res);
      return res.statusCode;
    };

    const statuses = [];
    for (let index = 0; index < 11; index += 1) {
      statuses.push(await attempt(index));
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });

  it('keeps one relay budget that forwarding headers cannot choose', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });
    const attempt = async (headers) => {
      const forwardedFor = headers['x-forwarded-for'];
      const req = {
        method: 'POST',
        ip: forwardedFor ?? '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
        headers: { host: '127.0.0.1:3000', ...headers },
        body: { password: '' },
      };
      consumeRelayProof(req);
      const res = createResponse();
      await auth.handleSessionCreate(req, res);
      return res.statusCode;
    };

    const statuses = [];
    for (let index = 0; index < 11; index += 1) {
      statuses.push(await attempt({
        'x-openchamber-relay-connection': `connection-${index}`,
        'x-forwarded-for': `203.0.113.${index + 1}`,
        ...relayProofHeaders(),
      }));
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
    expect(await attempt({})).toBe(401);
    expect(await attempt({
      'x-openchamber-relay-connection': 'connection-0',
      'x-forwarded-for': '203.0.113.250',
    })).toBe(401);
  });

  it('keeps separate budgets for clients behind a configured LAN proxy', async () => {
    process.env.OPENCHAMBER_TRUSTED_PROXIES = '10.0.0.0/24, fd00::5';
    try {
      const createUiAuth = await loadCreateUiAuth();
      const auth = createUiAuth({ password: 'secret' });
      const attempt = async (peer, forwardedFor) => {
        const req = {
          method: 'POST',
          ip: forwardedFor,
          socket: { remoteAddress: peer },
          headers: { host: '127.0.0.1:3000', 'x-forwarded-for': forwardedFor },
          body: { password: '' },
        };
        const res = createResponse();
        await auth.handleSessionCreate(req, res);
        return res.statusCode;
      };

      for (let index = 0; index < 10; index += 1) {
        expect(await attempt('::ffff:10.0.0.7', `198.51.100.${index}, 203.0.113.211`)).toBe(401);
      }
      expect(await attempt('::ffff:10.0.0.7', '203.0.113.211')).toBe(429);
      expect(await attempt('::ffff:10.0.0.7', '203.0.113.212')).toBe(401);
      expect(await attempt('fd00::5', '203.0.113.213')).toBe(401);
      for (let index = 0; index < 10; index += 1) {
        expect(await attempt('10.0.1.7', `203.0.113.${index}`)).toBe(401);
      }
      expect(await attempt('10.0.1.7', '203.0.113.99')).toBe(429);
    } finally {
      delete process.env.OPENCHAMBER_TRUSTED_PROXIES;
    }
  });

  it('counts rejected passkey assertions against the same budget as passwords', async () => {
    const createUiAuth = await loadCreateUiAuth();
    const auth = createUiAuth({ password: 'secret' });

    try {
      const statuses = [];
      for (let index = 0; index < 12; index += 1) {
        const req = {
          method: 'POST',
          ip: '198.51.100.99',
          headers: { host: '127.0.0.1:3000' },
          body: index % 2 === 0
            ? { response: { id: 'invalid-passkey-credential' } }
            : { password: '' },
        };
        const res = createResponse();
        if (index % 2 === 0) {
          await auth.handlePasskeyAuthenticationVerify(req, res);
        } else {
          await auth.handleSessionCreate(req, res);
        }
        statuses.push(res.statusCode);
      }

      expect(statuses.slice(0, 10).every((status) => status !== 429)).toBe(true);
      expect(statuses.slice(10)).toEqual([429, 429]);
    } finally {
      auth.dispose();
    }
  });
});
