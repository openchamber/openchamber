import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { createTerminalSocketUpgradeHandler } from '../terminal/socket-upgrade.js';
import { createTunnelAuth, hubBearerCheck } from './tunnel-auth.js';

const request = (cookie, ip = '203.0.113.10') => ({
  headers: { host: 'tunnel.example.com', cookie, 'x-forwarded-proto': 'https' },
  hostname: 'tunnel.example.com',
  secure: false,
  ip,
  socket: { remoteAddress: ip },
});

const response = () => ({ setHeader: vi.fn() });

const activeAuth = () => {
  const auth = createTunnelAuth();
  auth.setActiveTunnel({
    tunnelId: 'tunnel-1',
    publicUrl: 'https://tunnel.example.com',
    mode: 'managed-remote',
  });
  return auth;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('tunnel authentication lifecycle', () => {
  it('exchanges a bootstrap token once, reads its cookie and revokes the session', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    const bootstrap = auth.issueBootstrapToken({ ttlMs: 10_000 });
    expect(auth.getBootstrapStatus()).toEqual({ hasBootstrapToken: true, bootstrapExpiresAt: 11_000 });
    const res = response();
    const exchange = () => auth.exchangeBootstrapToken({
      req: request(), res, token: bootstrap.token, sessionTtlMs: 60_000,
    });

    expect(exchange()).toEqual({ ok: true, sessionExpiresAt: 61_000 });
    const cookie = res.setHeader.mock.calls[0][1];
    expect(cookie).toContain('HttpOnly; SameSite=Lax; Max-Age=60;');
    expect(cookie).toContain('; Secure');
    const sessionRequest = request(cookie.split(';')[0]);
    expect(auth.getTunnelSessionFromRequest(sessionRequest)).toMatchObject({
      tunnelId: 'tunnel-1', mode: 'managed-remote', expiresAt: 61_000,
    });
    expect(exchange()).toEqual({ ok: false, reason: 'expired' });
    expect(auth.getBootstrapStatus()).toEqual({ hasBootstrapToken: false, bootstrapExpiresAt: null });
    expect(auth.revokeTunnelArtifacts('tunnel-1')).toEqual({
      revokedBootstrapCount: 1, invalidatedSessionCount: 1,
    });
    expect(auth.getTunnelSessionFromRequest(sessionRequest)).toBeNull();
    expect(auth.listTunnelSessions()[0]).toMatchObject({
      status: 'inactive', inactiveReason: 'tunnel-revoked', revokedAt: 1_000,
    });
  });

  it('scopes the tunnel session cookie to the configured base path and clears a legacy root cookie', () => {
    vi.stubEnv('OPENCHAMBER_BASE_PATH', '/openchamber');
    const auth = activeAuth();
    const bootstrap = auth.issueBootstrapToken({ ttlMs: 10_000 });
    const res = response();
    expect(auth.exchangeBootstrapToken({ req: request(), res, token: bootstrap.token, sessionTtlMs: 60_000 }).ok).toBe(true);
    const cookie = res.setHeader.mock.calls[0][1];
    expect(cookie).toContain('Path=/openchamber;');
    expect(cookie).not.toContain('Path=/;');

    const clearRes = response();
    auth.clearTunnelSessionCookie(request(), clearRes);
    const headers = clearRes.setHeader.mock.calls[0][1];
    expect(headers).toHaveLength(2);
    expect(headers[0]).toContain('Path=/openchamber;');
    expect(headers[1]).toContain('Path=/;');
  });

  it('reads the nested-prefix tunnel cookie before an outer copy', () => {
    vi.stubEnv('OPENCHAMBER_BASE_PATH', '/openchamber/team');
    const auth = activeAuth();
    const bootstrap = auth.issueBootstrapToken({ ttlMs: 10_000 });
    const res = response();
    expect(auth.exchangeBootstrapToken({ req: request(), res, token: bootstrap.token, sessionTtlMs: 60_000 }).ok).toBe(true);
    const setCookie = res.setHeader.mock.calls[0][1];
    expect(setCookie).toContain('Path=/openchamber/team;');
    const issued = setCookie.split(';')[0];
    expect(auth.getTunnelSessionFromRequest(request(`${issued}; oc_tunnel_session=outer-prefix-token`))).toMatchObject({ tunnelId: 'tunnel-1' });
  });

  it('ends a session opened through a connect link from an account browser once that browser is removed', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    const live = new Set(['dev_browser']);
    auth.setAccountAuthorizer((account) => live.has(account.browserDeviceId));
    const account = { accountId: 'acc_1', accessEpoch: 1, browserDeviceId: 'dev_browser' };
    const bootstrap = auth.issueBootstrapToken({ ttlMs: null, account });
    const res = response();
    expect(auth.exchangeBootstrapToken({ req: request(), res, token: bootstrap.token, sessionTtlMs: 60_000 })).toMatchObject({ ok: true });
    const sessionRequest = request(res.setHeader.mock.calls[0][1].split(';')[0]);
    expect(auth.getTunnelSessionFromRequest(sessionRequest)).toMatchObject({ tunnelId: 'tunnel-1' });
    live.delete('dev_browser');
    expect(auth.getTunnelSessionFromRequest(sessionRequest)).toBeNull();
    const second = auth.issueBootstrapToken({ ttlMs: null, account });
    expect(auth.exchangeBootstrapToken({ req: request(undefined, '203.0.113.11'), res: response(), token: second.token, sessionTtlMs: 60_000 })).toEqual({ ok: false, reason: 'expired' });
  });

  it('keeps an unlimited bootstrap token usable and expires sessions at the exact deadline', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    const { token } = auth.issueBootstrapToken({ ttlMs: null });
    now.mockReturnValue(1_000_000);
    expect(auth.getBootstrapStatus()).toEqual({ hasBootstrapToken: true, bootstrapExpiresAt: null });
    const res = response();
    expect(auth.exchangeBootstrapToken({ req: request(), res, token, sessionTtlMs: 1_000 }).ok).toBe(true);
    const sessionRequest = request(res.setHeader.mock.calls[0][1].split(';')[0]);
    now.mockReturnValue(1_001_000);
    expect(auth.getTunnelSessionFromRequest(sessionRequest)).toBeNull();
    expect(auth.listTunnelSessions()[0]).toMatchObject({ status: 'inactive', inactiveReason: 'expired' });
  });

  it('keeps a bound socket alive for the full 30-day session, and forgets a disconnected one', () => {
    vi.useFakeTimers();
    try {
      const auth = activeAuth();
      const { token } = auth.issueBootstrapToken({ ttlMs: null });
      const res = response();
      const sessionTtlMs = 30 * 24 * 60 * 60 * 1000;
      auth.exchangeBootstrapToken({ req: request(), res, token, sessionTtlMs });
      const session = request(res.setHeader.mock.calls[0][1].split(';')[0]);
      const disconnected = vi.fn(), connected = vi.fn();
      auth.bindTunnelSession(session, disconnected)();
      const unbind = auth.bindTunnelSession(session, connected);
      vi.advanceTimersByTime(sessionTtlMs - 1);
      expect(connected).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(connected).toHaveBeenCalledOnce();
      expect(disconnected).not.toHaveBeenCalled();
      unbind();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects expired and non-text tokens without issuing cookies', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    const { token } = auth.issueBootstrapToken({ ttlMs: 1_000 });
    const res = response();
    for (const invalidToken of [undefined, null, '', 12, {}, []]) {
      expect(auth.exchangeBootstrapToken({
        req: request(), res, token: invalidToken, sessionTtlMs: 1_000,
      })).toEqual({ ok: false, reason: 'missing-token' });
    }
    now.mockReturnValue(2_000);
    expect(auth.exchangeBootstrapToken({ req: request(), res, token, sessionTtlMs: 1_000 }))
      .toEqual({ ok: false, reason: 'expired' });
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it.each([[undefined, 5], ['203.0.113.10', 20]])('limits failed exchanges for %s', (ip, attempts) => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    auth.issueBootstrapToken({ ttlMs: null });
    const req = request(undefined, ip);
    if (ip === undefined) {
      req.ip = undefined;
      req.socket.remoteAddress = undefined;
    }
    const res = response();
    const exchange = () => auth.exchangeBootstrapToken({ req, res, token: 'invalid', sessionTtlMs: 1_000 });
    for (let index = 0; index < attempts; index += 1) {
      expect(exchange()).toEqual({ ok: false, reason: 'invalid-token' });
    }
    expect(exchange()).toEqual({ ok: false, reason: 'rate-limited', retryAfter: 600 });
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('keys the exchange budget on the peer when a private address rotates X-Forwarded-For', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const auth = activeAuth();
    auth.issueBootstrapToken({ ttlMs: null });
    const res = response();
    const attempt = (forwardedFor) => {
      const req = request(undefined, forwardedFor);
      req.socket.remoteAddress = '192.168.1.50';
      return auth.exchangeBootstrapToken({ req, res, token: 'invalid', sessionTtlMs: 1_000 });
    };

    for (let index = 0; index < 20; index += 1) {
      expect(attempt(`203.0.113.${index}`)).toEqual({ ok: false, reason: 'invalid-token' });
    }
    expect(attempt('203.0.113.99')).toEqual({ ok: false, reason: 'rate-limited', retryAfter: 600 });
  });

  it('keeps separate exchange budgets for clients behind a configured LAN proxy', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    vi.stubEnv('OPENCHAMBER_TRUSTED_PROXIES', '172.18.0.2');
    const auth = activeAuth();
    auth.issueBootstrapToken({ ttlMs: null });
    const res = response();
    const attempt = (forwardedFor) => {
      const req = request(undefined, forwardedFor);
      req.socket.remoteAddress = '172.18.0.2';
      req.headers['x-forwarded-for'] = forwardedFor;
      return auth.exchangeBootstrapToken({ req, res, token: 'invalid', sessionTtlMs: 1_000 });
    };

    for (let index = 0; index < 20; index += 1) {
      expect(attempt('203.0.113.31')).toEqual({ ok: false, reason: 'invalid-token' });
    }
    expect(attempt('203.0.113.31')).toEqual({ ok: false, reason: 'rate-limited', retryAfter: 600 });
    expect(attempt('203.0.113.32')).toEqual({ ok: false, reason: 'invalid-token' });
  });

  it('preserves malformed cookie failures and ignores unrelated inherited cookie names', () => {
    const auth = activeAuth();
    expect(() => auth.getTunnelSessionFromRequest(request('oc_tunnel_session=%'))).toThrow(URIError);
    expect(auth.getTunnelSessionFromRequest(request('constructor=value; toString=other'))).toBeNull();
    expect(auth.getTunnelSessionFromRequest(request('oc_tunnel_session=constructor'))).toBeNull();
  });
});

const clientsWithHub = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-tunnel-hub-'));
  const clients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'remote-clients.json') });
  const hub = await clients.createClient({ label: 'laptop', clientKind: 'hub', dedupeKey: 'hub:hub-server-id-0001' });
  const phone = await clients.createClient({ label: 'phone', clientKind: 'mobile' });
  const desktop = await clients.createClient({ label: 'desktop', clientKind: 'desktop' });
  const auth = createTunnelAuth({
    authenticateHubBearer: hubBearerCheck((token, req) => clients.authenticateBearerToken(token, req)),
    subscribeClientRevoked: (listener) => clients.subscribeRevoked(listener),
  });
  auth.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com', mode: 'managed-remote' });
  return { auth, clients, hub, phone, desktop };
};

const bearerRequest = (token) => {
  const req = request(undefined);
  req.headers.authorization = `Bearer ${token}`;
  return req;
};

const httpGate = async (auth, req) => {
  const res = { setHeader: vi.fn(), status: vi.fn(() => res), json: vi.fn() };
  const next = vi.fn();
  await auth.requireTunnelSession(req, res, next);
  return next.mock.calls.length === 1 ? 'passed' : res.status.mock.calls[0]?.[0];
};

const upgradeGate = (auth, token, ws = null) => new Promise((resolve) => {
  const handler = createTerminalSocketUpgradeHandler({
    getWebSocketServer: () => ({
      handleUpgrade: (_req, _socket, _head, accepted) => {
        if (ws) accepted(ws);
        resolve('accepted');
      },
      emit: () => undefined,
    }),
    uiAuthController: { enabled: false, socketCredentialOf: async () => ({ clientId: null }) },
    tunnelAuthController: auth,
    isRequestOriginAllowed: async () => true,
    rejectWebSocketUpgrade: (_socket, code) => resolve(code),
    logger: { warn: () => undefined },
  });
  const req = {
    url: '/api/terminal/ws',
    headers: { host: 'tunnel.example.com', origin: 'https://tunnel.example.com', authorization: `Bearer ${token}` },
    socket: { remoteAddress: '203.0.113.10' },
  };
  handler(req, { destroyed: false, destroy: () => undefined, once: () => undefined }, Buffer.alloc(0));
});

describe('a hub on a public tunnel host', () => {
  it('passes the HTTP gate and the socket upgrade with its own bearer, where a phone or desktop bearer does not', async () => {
    const { auth, hub, phone, desktop } = await clientsWithHub();
    expect(await httpGate(auth, bearerRequest(hub.token))).toBe('passed');
    expect(await upgradeGate(auth, hub.token)).toBe('accepted');
    for (const other of [phone, desktop]) {
      expect(await httpGate(auth, bearerRequest(other.token))).toBe(401);
      expect(await upgradeGate(auth, other.token)).toBe(401);
    }
    expect(await httpGate(auth, bearerRequest('oc_client_unknown'))).toBe(401);
  });

  it('closes a hub\'s open terminal socket when the machine revokes the hub', async () => {
    const { auth, clients, hub, phone } = await clientsWithHub();
    const socketOf = () => {
      const listeners = [];
      return { terminate: vi.fn(() => { for (const listener of listeners.splice(0)) listener(); }), once: (event, listener) => { if (event === 'close') listeners.push(listener); } };
    };
    const hubSocket = socketOf();
    const otherHubSocket = socketOf();
    expect(await upgradeGate(auth, hub.token, hubSocket)).toBe('accepted');
    const other = await clients.createClient({ label: 'desk', clientKind: 'hub', dedupeKey: 'hub:hub-server-id-0002' });
    expect(await upgradeGate(auth, other.token, otherHubSocket)).toBe('accepted');
    await clients.revokeClient(phone.client.id);
    expect(hubSocket.terminate).not.toHaveBeenCalled();
    await clients.revokeClient(hub.client.id);
    expect(hubSocket.terminate).toHaveBeenCalledTimes(1);
    expect(otherHubSocket.terminate).not.toHaveBeenCalled();
  });

  it('stops passing once the hub is revoked on the machine', async () => {
    const { auth, clients, hub } = await clientsWithHub();
    await clients.revokeClient(hub.client.id);
    expect(await httpGate(auth, bearerRequest(hub.token))).toBe(401);
    expect(await upgradeGate(auth, hub.token)).toBe(401);
  });

  it('accepts no bearer at all without the client check, as before', async () => {
    const auth = activeAuth();
    const { hub } = await clientsWithHub();
    expect(await httpGate(auth, bearerRequest(hub.token))).toBe(401);
  });
});

