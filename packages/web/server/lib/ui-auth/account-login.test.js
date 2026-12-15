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
import { createBrowserDevices } from '../openchamber-account/browser-devices.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';
import { endRemovedMembers } from '../openchamber-account/server.js';
import { browserLoginMessage, keyId, toBase64Url } from '@openchamber/account-core';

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

const BROWSER_DEVICE = 'browser-device-0001';
const HOST_DEVICE = 'host-device-00000001';

const createStand = ({ access = 'owner', password = 'secret' } = {}) => {
  const lease = { accountId: 'acc-1', accessEpoch: 3, valid: true };
  const challenges = [];
  const clock = { now: 1_700_000_000_000 };
  const keys = {
    state: 'ready',
    members: { deviceId: HOST_DEVICE, keyspace: 'acct:acc-1', incarnation: 'AAAAAAAAAAAAAAAAAAAAAA', head: { seq: 2, digest: 'd' }, devices: [] },
  };
  const apiCalls = [];
  const enrolments = new Map();
  const api = { hold: null };
  const fetchImpl = vi.fn(async (url, init) => {
    const { pathname } = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    apiCalls.push({ method: init.method, pathname, auth: init.headers.get('authorization'), body });
    if (init.method === 'POST' && pathname === '/v1/keys/enrolments') {
      const held = api.hold;
      api.hold = null;
      await held?.();
      enrolments.set(body.id, { status: 'pending' });
      return new Response(JSON.stringify({ expiresAt: 1_700_000_600 }), { status: 200 });
    }
    if (init.method === 'DELETE' && enrolments.has(pathname.split('/').pop())) {
      enrolments.set(pathname.split('/').pop(), { status: 'cancelled' });
      return new Response(JSON.stringify({ status: 'cancelled' }), { status: 200 });
    }
    const enrolment = enrolments.get(pathname.split('/').pop());
    if (init.method === 'GET' && enrolment) return new Response(JSON.stringify(enrolment), { status: 200 });
    return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  });
  const browsers = createBrowserDevices({
    dataDir: fs.mkdtempSync(path.join(dataDir, 'stand-')),
    keys: {
      members: async () => {
        const held = keys.hold;
        keys.hold = null;
        await held?.();
        return keys.state === 'ready' ? keys.members : null;
      },
      status: () => [{ accountId: 'acc-1', keys: keys.state }],
    },
    now: () => clock.now,
    fetchImpl,
  });
  const accountLogin = {
    target: () => (lease.valid ? { apiUrl: 'https://api.example.test', instanceId: 'inst-1', accountId: lease.accountId, accessEpoch: lease.accessEpoch } : null),
    redeem: vi.fn(async (code, verifier, browserDevice) => {
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      if (code !== 'oc_login_good' || !challenges.includes(challenge)) return { status: 'rejected', reason: 'invalid_code' };
      return {
        status: 'ok', account: { id: lease.accountId, email: 'a@example.test', name: 'A', accessEpoch: lease.accessEpoch }, access,
        browserDevice: browserDevice ? { id: BROWSER_DEVICE, token: 'oc_app_browser' } : null,
      };
    }),
    isCurrent: (accountId, accessEpoch) => lease.valid && accountId === lease.accountId && accessEpoch >= lease.accessEpoch,
    browserLive: (accountId, deviceId) => browsers.isLive(accountId, deviceId),
    browsers,
  };
  const uiAuth = createUiAuth({ password, accountLogin });
  const tunnelAuth = createTunnelAuth();
  const app = express();
  registerAccountLoginRoutes(app, {
    accountLogin,
    advertisedOrigins: async () => [ORIGIN, 'https://tunnel.example.com'],
    classifyRequestScope: (req) => tunnelAuth.classifyRequestScope(req),
    uiSessionsEnabled: () => uiAuth.enabled,
    issueUiSession: (req, res, account) => uiAuth.issueAccountSession(req, res, account),
    issueTunnelSession: async (req, res, account, isAuthorized) => tunnelAuth.issueAuthorizedSession({ req, res, isAuthorized, account, sessionTtlMs: 60_000 }),
    now: () => clock.now,
  });
  app.post('/auth/session', express.json(), (req, res) => uiAuth.handleSessionCreate(req, res));
  app.get('/auth/session', (req, res) => uiAuth.handleSessionStatus(req, res));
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

  const start = async (host = HOST, returnPath = '/sessions/abc?tab=chat', headers = {}, browserKeys = '') => {
    const response = await request(app).get('/auth/account/start').query({ return: returnPath, ...(browserKeys ? { browser: browserKeys } : {}) }).set('Host', host).set(headers);
    const location = new URL(response.headers.location);
    challenges.push(location.searchParams.get('code_challenge'));
    const cookie = response.headers['set-cookie'][0].split(';')[0];
    return { response, location, cookie, state: location.searchParams.get('state') };
  };
  const callback = (cookie, query, host = HOST, headers = {}) => request(app).get('/auth/account/callback').query(query).set('Host', host).set('Cookie', cookie).set(headers);
  const member = (browser, { id = BROWSER_DEVICE, revoked = false } = {}) => {
    keys.members = { ...keys.members, devices: [...keys.members.devices.filter((device) => device.id !== id), { id, kind: 'browser', encPub: browser.encPub, signPub: browser.signPub, revoked }] };
  };

  return { app, lease, clock, keys, accountLogin, uiAuth, tunnelAuth, start, callback, streams, member, apiCalls, enrolments, api };
};

const createBrowser = async () => {
  const subtle = globalThis.crypto.subtle;
  const encryption = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const signing = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const signRaw = new Uint8Array(await subtle.exportKey('raw', signing.publicKey));
  return {
    encPub: toBase64Url(new Uint8Array(await subtle.exportKey('raw', encryption.publicKey))),
    signPub: toBase64Url(signRaw),
    keyId: await keyId(signRaw),
    sign: async (message) => toBase64Url(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signing.privateKey, message))),
  };
};

const stepCookieOf = (response) => (response.headers['set-cookie'] ?? []).find((value) => value.startsWith('oc_account_browser='))?.split(';')[0];

const openStep = async (stand, { host = HOST, headers = {}, browserKeys = '' } = {}) => {
  const { cookie, state } = await stand.start(host, '/sessions/abc?tab=chat', headers, browserKeys);
  const response = await stand.callback(cookie, { code: 'oc_login_good', state }, host, headers);
  const step = stepCookieOf(response);
  const call = (method, route, body) => {
    const pending = request(stand.app)[method](`/auth/account/browser${route}`).set('Host', host).set('Cookie', step).set(headers);
    return body === undefined ? pending : pending.send(body);
  };
  return { response, step, call };
};

const prove = async (stand, browser, call, answer, { at = stand.clock.now, sig } = {}) => {
  const message = await browserLoginMessage({
    keyspace: answer.keyspace, incarnation: answer.incarnation, instanceId: answer.instanceId, browserDeviceId: answer.deviceId, challenge: answer.challenge, at,
  });
  return call('post', '/prove', { at, sig: sig ?? await browser.sign(message) });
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
  it('opens nothing by itself: the browser has to be added to the account first', async () => {
    const stand = createStand();
    const { response, step, call } = await openStep(stand);
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login=browser');
    expect(response.headers['set-cookie']).toContain('oc_account_login=; Path=/auth/account; HttpOnly; SameSite=Lax; Max-Age=0');
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(step).toMatch(/^oc_account_browser=[\w-]+$/);
    expect(stand.accountLogin.redeem.mock.calls[0][2]).toEqual({ name: 'Browser', platform: 'web' });
    expect((await call('get', '')).body).toEqual({ state: 'keys', accountId: 'acc-1' });
    const browser = await createBrowser();
    expect((await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body)
      .toEqual({ state: 'enrol', keyspace: 'acct:acc-1', deviceId: BROWSER_DEVICE, ended: null, accountId: 'acc-1' });
    expect((await call('post', '/prove', { at: stand.clock.now, sig: 'AAAA' })).status).toBe(400);
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', step)).status).toBe(401);
  });

  it('posts the enrolment with the browser device token and lets the browser in once an enrolled device approved it', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const { call } = await openStep(stand);
    await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub });
    const enrolment = { id: 'enrolment-id-000001', enrolNonce: 'bm9uY2U', tag: 'dGFn', commit: 'Y29tbWl0' };
    const waiting = await call('post', '/enrolment', enrolment);
    expect(waiting.body).toMatchObject({ state: 'waiting', enrolmentId: enrolment.id, expiresAt: 1_700_000_600_000, challenge: null });
    const posted = stand.apiCalls.find((entry) => entry.pathname === '/v1/keys/enrolments');
    expect(posted).toMatchObject({ method: 'POST', auth: 'Bearer oc_app_browser', body: { ...enrolment, encPub: browser.encPub, signPub: browser.signPub } });
    stand.enrolments.set(enrolment.id, { status: 'approved' });
    stand.member(browser);
    const ready = await call('get', '');
    expect(ready.body).toMatchObject({ state: 'prove', keyspace: 'acct:acc-1', instanceId: 'inst-1', deviceId: BROWSER_DEVICE });
    const done = await prove(stand, browser, call, ready.body);
    expect(done.body).toEqual({ state: 'done', returnPath: '/sessions/abc?tab=chat' });
    const session = sessionCookieOf(done);
    expect(decodeJwt(session)).toMatchObject({ type: 'ui-session', accountId: 'acc-1', accessEpoch: 3, browserDeviceId: BROWSER_DEVICE });
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(200);
  });

  it('signs a browser that already is a member in after it signs the host challenge, and reuses its browser device', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const first = await openStep(stand);
    await first.call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub });
    stand.member(browser);
    await first.call('delete', '');
    const { call } = await openStep(stand, { browserKeys: browser.keyId });
    expect(stand.accountLogin.redeem.mock.calls[1][2]).toBeNull();
    const answer = (await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    expect(answer.state).toBe('prove');
    const done = await prove(stand, browser, call, answer);
    expect(done.body.state).toBe('done');
    expect(decodeJwt(sessionCookieOf(done)).browserDeviceId).toBe(BROWSER_DEVICE);
    expect((await call('get', '')).status).toBe(404);
  });

  it('refuses a wrong signature, a stale one and a replayed challenge', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const other = await createBrowser();
    stand.member(browser);
    const wrong = await openStep(stand);
    const answer = (await wrong.call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    const refused = await prove(stand, other, wrong.call, answer);
    expect(refused.body).toEqual({ state: 'ended', reason: 'refused' });
    expect(sessionCookieOf(refused)).toBeUndefined();
    expect((await wrong.call('get', '')).status).toBe(404);

    const stale = await openStep(stand, { browserKeys: browser.keyId });
    const staleAnswer = (await stale.call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    expect((await prove(stand, browser, stale.call, staleAnswer, { at: stand.clock.now - 10 * 60_000 })).body).toEqual({ state: 'ended', reason: 'refused' });
  });

  it('refuses a removed browser and another device posing as it', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    stand.member(browser, { revoked: true });
    const removed = await openStep(stand);
    expect((await removed.call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body).toEqual({ state: 'ended', reason: 'removed', accountId: 'acc-1' });

    const impostor = await createBrowser();
    stand.member(browser);
    const posing = await openStep(stand);
    expect((await posing.call('post', '/keys', { encPub: impostor.encPub, signPub: impostor.signPub })).body).toEqual({ state: 'ended', reason: 'removed', accountId: 'acc-1' });

    await openStep(stand, { browserKeys: browser.keyId });
    expect(stand.accountLogin.redeem.mock.calls[2][2]).not.toBeNull();
  });

  const proveWhileHeld = async (stand, during) => {
    const browser = await createBrowser();
    stand.member(browser);
    const { call } = await openStep(stand);
    const answer = (await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    let reached;
    let release;
    const holding = new Promise((resolve) => { reached = resolve; });
    stand.keys.hold = () => {
      reached();
      return new Promise((resolve) => { release = resolve; });
    };
    const proving = prove(stand, browser, call, answer);
    await holding;
    await during(call);
    release();
    return proving;
  };

  it('does not sign the browser in when Cancel lands while its proof is being checked', async () => {
    const stand = createStand();
    const done = await proveWhileHeld(stand, (call) => call('delete', ''));
    expect(done.body).toEqual({ state: 'ended', reason: 'cancelled' });
    expect(sessionCookieOf(done)).toBeUndefined();
  });

  it('does not sign the browser in when the server leaves the account while its proof is being checked', async () => {
    const stand = createStand();
    const done = await proveWhileHeld(stand, () => { stand.lease.valid = false; });
    expect(done.body).toEqual({ state: 'ended', reason: 'signed_out' });
    expect(sessionCookieOf(done)).toBeUndefined();
  });

  it('does not sign the browser in when a newer key chain removes it while its proof is being checked', async () => {
    const stand = createStand();
    const done = await proveWhileHeld(stand, () => { stand.accountLogin.browsers.settle('acc-1', new Set([HOST_DEVICE])); });
    expect(done.body).toEqual({ state: 'ended', reason: 'removed' });
    expect(sessionCookieOf(done)).toBeUndefined();
  });

  it('signs the browser in when a newer key chain that still lists it lands while its proof is being checked', async () => {
    const stand = createStand();
    const done = await proveWhileHeld(stand, () => { stand.accountLogin.browsers.settle('acc-1', new Set([HOST_DEVICE, BROWSER_DEVICE])); });
    expect(done.body.state).toBe('done');
  });

  it('withdraws the approval request when Cancel lands while it is being sent', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const { call } = await openStep(stand);
    await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub });
    let reached;
    let release;
    const holding = new Promise((resolve) => { reached = resolve; });
    stand.api.hold = () => {
      reached();
      return new Promise((resolve) => { release = resolve; });
    };
    const enrolment = { id: 'enrolment-id-000002', enrolNonce: 'bm9uY2U', tag: 'dGFn', commit: 'Y29tbWl0' };
    const posting = call('post', '/enrolment', enrolment).then((response) => response);
    await holding;
    expect((await call('delete', '')).body).toEqual({ state: 'ended', reason: 'cancelled' });
    release();
    expect((await posting).body).toEqual({ state: 'ended', reason: 'cancelled' });
    expect(stand.enrolments.get(enrolment.id)).toEqual({ status: 'cancelled' });
  });

  it('cancels an enrolment whose answer arrives after the step expired', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const { call } = await openStep(stand);
    await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub });
    let reached;
    let release;
    const holding = new Promise((resolve) => { reached = resolve; });
    stand.api.hold = () => {
      reached();
      return new Promise((resolve) => { release = resolve; });
    };
    const enrolment = { id: 'enrolment-id-000003', enrolNonce: 'bm9uY2U', tag: 'dGFn', commit: 'Y29tbWl0' };
    const posting = call('post', '/enrolment', enrolment).then((response) => response);
    await holding;
    stand.clock.now += 16 * 60_000;
    release();
    expect((await posting).body).toEqual({ state: 'ended', reason: 'expired' });
    expect(stand.enrolments.get(enrolment.id)).toEqual({ status: 'cancelled' });
  });

  it('stops using the browser device token once the server left the account', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const { call } = await openStep(stand);
    await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub });
    stand.lease.valid = false;
    const refused = await call('post', '/enrolment', { id: 'enrolment-id-000001', enrolNonce: 'bm9uY2U', tag: 'dGFn', commit: 'Y29tbWl0' });
    expect(refused.body).toEqual({ state: 'ended', reason: 'signed_out' });
    expect(stand.apiCalls).toEqual([]);
    stand.lease.valid = true;
    expect((await call('get', '')).status).toBe(404);
  });

  it('says so when this server is not part of the account storage', async () => {
    const stand = createStand();
    stand.keys.state = 'needs-setup';
    const browser = await createBrowser();
    const { call } = await openStep(stand);
    expect((await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body).toEqual({ state: 'unavailable', reason: 'needs_setup', accountId: 'acc-1' });
  });

  it('rejects a wrong or missing state without redeeming, and the transaction is spent', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    const wrong = await stand.callback(cookie, { code: 'oc_login_good', state: `${state.slice(0, -1)}${state.endsWith('x') ? 'y' : 'x'}` });
    expect(wrong.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=expired');
    const retry = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(retry.headers.location).toBe('/?account_login_error=expired');
    const noCookie = await request(stand.app).get('/auth/account/callback').query({ code: 'oc_login_good', state }).set('Host', HOST);
    expect(noCookie.headers.location).toBe('/?account_login_error=expired');
    expect(stand.accountLogin.redeem).not.toHaveBeenCalled();
  });

  it('rejects the wrong state when the generated state already ends in x', async () => {
    const realRandomBytes = crypto.randomBytes.bind(crypto);
    const randomBytes = vi.spyOn(crypto, 'randomBytes').mockImplementation((size, ...args) => {
      if (size !== 24) return realRandomBytes(size, ...args);
      const bytes = realRandomBytes(size);
      bytes[bytes.length - 1] = 0x31;
      return bytes;
    });
    try {
      const stand = createStand();
      const { cookie, state } = await stand.start();
      expect(state.endsWith('x')).toBe(true);
      const wrong = await stand.callback(cookie, { code: 'oc_login_good', state: `${state.slice(0, -1)}${state.endsWith('x') ? 'y' : 'x'}` });
      expect(wrong.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=expired');
      expect(stand.accountLogin.redeem).not.toHaveBeenCalled();
    } finally {
      randomBytes.mockRestore();
    }
  });

  it('refuses a replayed transaction', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    await stand.callback(cookie, { code: 'oc_login_good', state });
    const replay = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(replay.headers.location).toBe('/?account_login_error=expired');
    expect(stepCookieOf(replay)).toBeUndefined();
    expect(stand.accountLogin.redeem).toHaveBeenCalledTimes(1);
  });

  it('does not sign in an account that is not the owner', async () => {
    const stand = createStand({ access: 'shared' });
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_good', state });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=not_owner');
    expect(stepCookieOf(response)).toBeUndefined();
  });

  it('reports a code the account service rejects', async () => {
    const stand = createStand();
    const { cookie, state } = await stand.start();
    const response = await stand.callback(cookie, { code: 'oc_login_forged', state });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login_error=rejected');
  });

  it('issues a tunnel session on the tunnel host only to a member browser, ending with the account lease', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    stand.member(browser);
    stand.tunnelAuth.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    const forwarded = { 'X-Forwarded-Proto': 'https' };
    const { response, call } = await openStep(stand, { host: 'tunnel.example.com', headers: forwarded });
    expect(response.headers.location).toBe('/sessions/abc?tab=chat&account_login=browser');
    expect(response.headers['set-cookie'].some((value) => value.startsWith('oc_tunnel_session='))).toBe(false);
    const answer = (await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    const done = await prove(stand, browser, call, answer);
    const tunnelCookie = done.headers['set-cookie'].find((value) => value.startsWith('oc_tunnel_session=')).split(';')[0];
    const probe = () => request(stand.app).get('/tunnel-probe').set('Host', 'tunnel.example.com').set('Cookie', tunnelCookie);
    expect((await probe()).body.ok).toBe(true);
    stand.lease.accessEpoch = 4;
    expect((await probe()).body.ok).toBe(false);
  });
});

describe('account-bound sessions', () => {
  const signIn = async (stand, browser) => {
    const resolved = browser ?? await createBrowser();
    stand.member(resolved);
    const { call } = await openStep(stand);
    const answer = (await call('post', '/keys', { encPub: resolved.encPub, signPub: resolved.signPub })).body;
    return sessionCookieOf(await prove(stand, resolved, call, answer));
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

  it('ends the session of a browser removed from the account at the next check and says why', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const session = await signIn(stand, browser);
    stand.member(browser, { revoked: true });
    const probe = () => request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session);
    expect((await probe()).status).toBe(200);
    stand.clock.now += 3 * 60_000;
    const refused = await probe();
    expect(refused.status).toBe(401);
    const marker = refused.headers['set-cookie'].find((value) => value.startsWith('oc_account_ended=')).split(';')[0];
    expect(marker).toBe('oc_account_ended=browser_removed');
    const status = await request(stand.app).get('/auth/session').set('Host', HOST).set('Cookie', marker);
    expect(status.status).toBe(401);
    expect(status.body.accountLogin).toEqual({ available: true, ended: 'browser_removed' });
    expect(status.headers['set-cookie']).toContain('oc_account_ended=; Path=/auth/session; HttpOnly; SameSite=Strict; Max-Age=0');
  });

  it('keeps the session while the account service cannot be asked', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    stand.keys.state = 'offline';
    stand.clock.now += 3 * 60_000;
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(200);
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
    const statusBody = async () => (await request(stand.app).get('/auth/session').set('Host', HOST)).body;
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

  it('ends a URL token from an account session once its browser leaves the account', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const session = await signIn(stand, browser);
    const minted = await request(stand.app).post('/auth/url-token').set('Host', HOST).set('Cookie', session);
    const probe = () => stand.uiAuth.requireAuth(
      { method: 'GET', path: '/api/fs/raw', url: `/api/fs/raw?oc_url_token=${minted.body.token}`, headers: { host: HOST } },
      { setHeader() {}, status() { return this; }, json() { return this; } },
      () => 'passed',
    );
    expect(await probe()).toBe('passed');
    stand.member(browser, { revoked: true });
    stand.clock.now += 3 * 60_000;
    expect(await probe()).not.toBe('passed');
  });

  it('closes the streams of a browser and refuses its session as soon as the machine sees it left the key chain', async () => {
    const stand = createStand();
    const browser = await createBrowser();
    const session = await signIn(stand, browser);
    const members = createLiveMembers();
    const keys = { members: async () => stand.keys.members };
    members.onChange((accountId, live) => stand.accountLogin.browsers.settle(accountId, live));
    members.onChange(endRemovedMembers({ clientRevoker: { revokeRemovedMemberClients: async () => [] }, connections: clientConnections }));
    await members.observe(keys, ['acc-1']);
    const { closed } = await openStream(stand, HOST, session);
    stand.member(browser, { revoked: true });
    stand.keys.members = { ...stand.keys.members, head: { seq: 3, digest: 'e' } };
    await members.observe(keys, ['acc-1']);
    expect(await closed).toBe('closed');
    expect((await request(stand.app).get('/probe').set('Host', HOST).set('Cookie', session)).status).toBe(401);
  });

  const openStream = async (stand, host, cookie, headers = {}, streamPath = '/api/event') => {
    const server = stand.app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const closed = new Promise((resolve) => {
      const req = http.get({ port: server.address().port, path: streamPath, headers: { Host: host, Cookie: cookie, ...headers } }, (res) => {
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

  it.each(['/api/event/', '/API/Event'])('closes a stream opened through the routed variant %s when the account ends', async (streamPath) => {
    const stand = createStand();
    const session = await signIn(stand);
    const { closed } = await openStream(stand, HOST, session, {}, streamPath);
    expect(clientConnections.closeAccount('acc-1')).toBe(1);
    expect(await closed).toBe('closed');
  });

  it('tracks a HEAD request to a stream so the account ending closes it', async () => {
    const stand = createStand();
    const session = await signIn(stand);
    const server = stand.app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const closed = new Promise((resolve) => {
      const req = http.request({ port: server.address().port, path: '/api/event', method: 'HEAD', headers: { Host: HOST, Cookie: session } }, (res) => {
        res.on('data', () => {});
        res.once('close', () => resolve('closed'));
      });
      req.once('error', () => resolve('closed'));
      req.end();
    }).finally(() => server.close());
    await vi.waitFor(() => expect(stand.streams).toHaveLength(1));
    expect(clientConnections.closeAccount('acc-1')).toBe(1);
    expect(await closed).toBe('closed');
  });

  it('closes open streams of an account tunnel session when the account ends', async () => {
    const stand = createStand();
    stand.tunnelAuth.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    const forwarded = { 'X-Forwarded-Proto': 'https' };
    const browser = await createBrowser();
    stand.member(browser);
    const { call } = await openStep(stand, { host: 'tunnel.example.com', headers: forwarded });
    const answer = (await call('post', '/keys', { encPub: browser.encPub, signPub: browser.signPub })).body;
    const response = await prove(stand, browser, call, answer);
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
    expect(stepCookieOf(response)).toBeUndefined();
  });
});
