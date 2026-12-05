import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import request from 'supertest';
import { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import { registerAccountLoginRoutes, safeReturnPath } from './account-login.js';
import { createApiAuthGate } from '../server-frame/api-auth-gate.js';
import { clientConnections } from '../client-auth/client-connections.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-account-login-test-'));
let createUiAuth;

beforeAll(async () => {
  process.env.OPENCHAMBER_DATA_DIR = dataDir;
  process.env.OPENCODE_JWT_SECRET = 'account-login-test-secret';
  ({ createUiAuth } = await import('./ui-auth.js'));
});

afterAll(() => {
  delete process.env.OPENCODE_JWT_SECRET;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const HOST = 'localhost:4000';
const ORIGIN = `http://${HOST}`;

const createStand = ({ access = 'owner', password = 'secret' } = {}) => {
  const lease = { accountId: 'acc-1', accessEpoch: 3, valid: true };
  const challenges = [];
  const accountLogin = {
    target: () => (lease.valid ? { apiUrl: 'https://api.example.test', instanceId: 'inst-1', accountId: lease.accountId, accessEpoch: lease.accessEpoch } : null),
    redeem: vi.fn(async (code, verifier) => {
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      if (code !== 'oc_login_good' || !challenges.includes(challenge)) return { status: 'rejected', reason: 'invalid_code' };
      return { status: 'ok', account: { id: lease.accountId, email: 'a@example.test', name: 'A', accessEpoch: lease.accessEpoch }, access };
    }),
    isCurrent: (accountId, accessEpoch) => lease.valid && accountId === lease.accountId && accessEpoch >= lease.accessEpoch,
  };
  const uiAuth = createUiAuth({ password, accountLogin });
  const tunnelAuth = createTunnelAuth();
  const app = express();
  registerAccountLoginRoutes(app, {
    accountLogin,
    advertisedOrigins: async () => [ORIGIN, 'https://tunnel.example.com'],
    classifyRequestScope: (req) => tunnelAuth.classifyRequestScope(req),
    issueUiSession: (req, res, account) => uiAuth.issueAccountSession(req, res, account),
    issueTunnelSession: async (req, res, account, isAuthorized) => tunnelAuth.issueAuthorizedSession({ req, res, isAuthorized, account, sessionTtlMs: 60_000 }),
  });
  app.post('/auth/session', express.json(), (req, res) => uiAuth.handleSessionCreate(req, res));
  app.get('/probe', (req, res, next) => uiAuth.requireAuth(req, res, next), (_req, res) => res.json({ ok: true }));
  app.get('/tunnel-probe', (req, res) => res.json({ ok: Boolean(tunnelAuth.getTunnelSessionFromRequest(req)) }));
  app.post('/auth/url-token', (req, res) => uiAuth.handleUrlAuthToken(req, res));
  const streams = [];
  app.use('/api', createApiAuthGate({ tunnelAuthController: tunnelAuth, uiAuthController: uiAuth }));
  app.get('/api/event', (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': open\n\n');
    streams.push(res);
  });

  const start = async (host = HOST, returnPath = '/sessions/abc?tab=chat', headers = {}) => {
    const response = await request(app).get('/auth/account/start').query({ return: returnPath }).set('Host', host).set(headers);
    const location = new URL(response.headers.location);
    challenges.push(location.searchParams.get('code_challenge'));
    const cookie = response.headers['set-cookie'][0].split(';')[0];
    return { response, location, cookie, state: location.searchParams.get('state') };
  };
  const callback = (cookie, query, host = HOST, headers = {}) => request(app).get('/auth/account/callback').query(query).set('Host', host).set('Cookie', cookie).set(headers);

  return { app, lease, accountLogin, uiAuth, tunnelAuth, start, callback, streams };
};

const sessionCookieOf = (response) => (response.headers['set-cookie'] ?? []).find((value) => value.startsWith('oc_ui_session_4000='))?.split(';')[0];
const decodeJwt = (cookie) => JSON.parse(Buffer.from(decodeURIComponent(cookie.split('=')[1]).split('.')[1], 'base64url').toString('utf8'));

describe('account login start', () => {
  it('redirects to the instance login with the exact callback, a PKCE challenge and a transaction cookie', async () => {
    const stand = createStand();
    const { response, location } = await stand.start();
    expect(response.status).toBe(302);
    expect(`${location.origin}${location.pathname}`).toBe('https://api.example.test/v1/auth/instance-login');
    expect(location.searchParams.get('instance')).toBe('inst-1');
    expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/account/callback`);
    expect(location.searchParams.get('state')).toMatch(/^[\w-]{32}$/);
    expect(location.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    const cookie = response.headers['set-cookie'][0];
    expect(cookie).toMatch(/^oc_account_login=[\w-]+; Path=\/auth\/account; HttpOnly; SameSite=Lax; Max-Age=600$/);
    expect(cookie).not.toContain(location.searchParams.get('state'));
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 404 when this server has no account to sign in with', async () => {
    const stand = createStand();
    stand.lease.valid = false;
    const response = await request(stand.app).get('/auth/account/start').set('Host', HOST);
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'account_login_unavailable' });
  });

  it('refuses an origin the host does not advertise', async () => {
    const stand = createStand();
    const response = await request(stand.app).get('/auth/account/start').set('Host', 'evil.example.com');
    expect(response.status).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('keeps only same-origin return paths', () => {
    expect(safeReturnPath('/sessions/1?x=1#y')).toBe('/sessions/1?x=1#y');
    expect(safeReturnPath('/?account_login_error=expired&a=1')).toBe('/?a=1');
    expect(safeReturnPath('//evil.example.com/x')).toBe('/');
    expect(safeReturnPath('/\\evil.example.com')).toBe('/');
    expect(safeReturnPath('https://evil.example.com')).toBe('/');
    expect(safeReturnPath('/auth/account/start')).toBe('/');
    expect(safeReturnPath(undefined)).toBe('/');
  });
});

describe('account login callback', () => {
  it('signs the owner in with a session bound to the account and returns to the stored path', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/sessions/abc?tab=chat');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['set-cookie']).toContain('oc_account_login=; Path=/auth/account; HttpOnly; SameSite=Lax; Max-Age=0');
    const session = sessionCookieOf(response);
    expect(decodeJwt(session)).toMatchObject({ type: 'ui-session', accountId: 'acc-1', accessEpoch: 3 });
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(200);
  });

  it('rejects a wrong or missing state without redeeming, and the transaction is spent', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    const wrong = await stand.callback(cookie, { code: 'oc_login_good', state: `${state.slice(0, -1)}x` });
    expect(wrong.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=expired');
    const retry = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(retry.headers.location).toBe('/?account_login_error=expired');
    const noCookie = await request(stand.app).get('/auth/account/callback').query({ code: 'oc_login_good', state }).set('Host', HOST);
    expect(noCookie.headers.location).toBe('/?account_login_error=expired');
    expect(stand.accountLogin.redeem).not.toHaveBeenCalled();
  });

  it('refuses a replayed transaction after a successful sign-in', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    await stand.callback(cookie, { code: 'oc_login_good', state });
    const replay = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(replay.headers.location).toBe('/?account_login_error=expired');
    expect(sessionCookieOf(replay)).toBeUndefined();
    expect(stand.accountLogin.redeem).toHaveBeenCalledTimes(1);
  });

  it('does not sign in an account that is not the owner', async () => {
    const stand = createStand({ access: 'shared' });
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=not_owner');
    expect(sessionCookieOf(response)).toBeUndefined();
  });

  it('reports a code the account service rejects', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_forged', state });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=rejected');
  });

  it('issues a tunnel session on the tunnel host that ends with the account lease', async () => {
    const stand = createStand();
    stand.tunnelAuth.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    const forwarded = { 'X-Forwarded-Proto': 'https' };
    const { response: started, cookie, state } = await stand.start('tunnel.example.com', '/', forwarded);
    expect(started.headers['set-cookie'][0]).toMatch(/; Secure$/);
    const response = await stand.callback(cookie, { code: 'oc_login_good', state }, 'tunnel.example.com', forwarded);
    expect(response.headers.location).toBe('/');
    const tunnelCookie = response.headers['set-cookie'].find((value) => value.startsWith('oc_tunnel_session=')).split(';')[0];
    const probe = () => request(stand.app).get('/tunnel-probe').set('Host', 'tunnel.example.com').set('Cookie', tunnelCookie);
    expect((await probe()).body.ok).toBe(true);
    stand.lease.accessEpoch = 4;
    expect((await probe()).body.ok).toBe(false);
  });
});

describe('account-bound sessions', () => {
  const signIn = async (stand) => {
    const { cookie, state } = await stand.start();
    return sessionCookieOf(await stand.callback(cookie, { code: 'oc_login_good', state }));
  };

  it('stops accepting the session once the owner epoch moves past it', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    stand.lease.accessEpoch = 4;
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(401);
  });

  it('stops accepting the session when the server loses its account lease', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    stand.lease.valid = false;
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(401);
  });

  it('leaves password sessions alone whatever the account state', async () => {
    const stand = createStand();
    stand.lease.valid = false;
    const login = await request(stand.app).post('/auth/session').set('Host', HOST).send({ password: 'secret' });
    const session = sessionCookieOf(login);
    expect(decodeJwt(session).accountId).toBeUndefined();
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(200);
  });

  it('tells the locked screen whether account sign-in is available', async () => {
    const stand = createStand();
    const statusBody = async () => {
      let body = null;
      await stand.uiAuth.handleSessionStatus({ headers: { host: HOST } }, {
        setHeader() {},
        status() { return this; },
        json(payload) { body = payload; return this; },
      });
      return body;
    };
    expect((await statusBody()).accountLogin).toEqual({ available: true });
    stand.lease.valid = false;
    expect((await statusBody()).accountLogin).toEqual({ available: false });
  });

  it('lets a URL token from an account session work only while the session would', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    const minted = await request(stand.app).post('/auth/url-token').set('Host', HOST).set('Cookie', session);
    expect(minted.status).toBe(200);
    const probe = () => stand.uiAuth.requireAuth(
      { method: 'GET', path: '/api/fs/raw', url: `/api/fs/raw?oc_url_token=${minted.body.token}`, headers: { host: HOST } },
      { setHeader() {}, status() { return this; }, json() { return this; } },
      () => 'passed',
    );
    expect(await probe()).toBe('passed');
    stand.lease.accessEpoch = 4;
    expect(await probe()).not.toBe('passed');
  });

  const openStream = async (stand, host, cookie, headers = {}) => {
    const server = stand.app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const closed = new Promise((resolve) => {
      const req = http.get({ port: server.address().port, path: '/api/event', headers: { Host: host, Cookie: cookie, ...headers } }, (res) => {
        res.on('data', () => {});
        res.once('close', () => resolve('closed'));
      });
      req.once('error', () => resolve('closed'));
    }).finally(() => server.close());
    await vi.waitFor(() => expect(stand.streams).toHaveLength(1));
    return { closed };
  };

  it('closes open streams of an account session when the account ends or its epoch moves on', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    const { closed } = await openStream(stand, HOST, session);
    expect(clientConnections.closeAccount('acc-1', 3)).toBe(0);
    expect(clientConnections.closeAccount('acc-1', 4)).toBe(1);
    expect(await closed).toBe('closed');
    expect(stand.streams[0].destroyed).toBe(true);
  });

  it('closes open streams of an account tunnel session when the account ends', async () => {
    const stand = createStand();
    stand.tunnelAuth.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    const forwarded = { 'X-Forwarded-Proto': 'https' };
    const { cookie, state } = await stand.start('tunnel.example.com', '/', forwarded);
    const response = await stand.callback(cookie, { code: 'oc_login_good', state }, 'tunnel.example.com', forwarded);
    const tunnelCookie = response.headers['set-cookie'].find((value) => value.startsWith('oc_tunnel_session=')).split(';')[0];
    const { closed } = await openStream(stand, 'tunnel.example.com', tunnelCookie, forwarded);
    expect(clientConnections.closeAccount('acc-1')).toBe(1);
    expect(await closed).toBe('closed');
  });

  it('just returns when the server has no UI password', async () => {
    const stand = createStand({ password: '' });
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat');
    expect(sessionCookieOf(response)).toBeUndefined();
  });
});
