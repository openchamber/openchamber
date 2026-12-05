import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveAccountApiUrl } from './endpoint.js';
import { registerOpenChamberAccountRoutes } from './routes.js';
import { createOpenChamberAccountRuntime } from './runtime.js';

const STAGING = 'https://api-staging.example.test';
const PRODUCTION = 'https://api.example.test';

const tempDirs = [];
const makeDataDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-account-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const account = (id = 'acc_1', email = 'me@example.test') => ({
  id, email, emailVerified: true, pendingEmail: null, firstName: 'Ada', lastName: 'L', avatarUrl: null, managed: null, createdAt: 1,
});

/** The account API as the app sees it: device flow, account read and self-revoke. */
const fakeApi = () => {
  const state = {
    calls: [],
    approve: false,
    deny: false,
    offline: false,
    issued: 0,
    revoked: new Set(),
    tokens: new Map(),
    startBodies: [],
    heartbeats: [],
    claims: [],
    liveDeviceIds: ['dev_9'],
    claimConflict: false,
    nextAccount: null,
    wakes: [],
    wakeAnswers: new Map(),
  };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const token = (new Headers(init.headers).get('authorization') ?? '').replace('Bearer ', '');
    state.calls.push({ origin: url.origin, method, path: url.pathname, token });
    if (state.offline) throw new TypeError('fetch failed');
    if (url.pathname === '/v1/auth/device/start') {
      state.startBodies.push(JSON.parse(init.body));
      return json(200, {
        deviceCode: 'oc_device_abc', userCode: 'ABCD-EFGH', verificationUri: 'https://site.example.test/activate/',
        verificationUriComplete: 'https://site.example.test/activate/?code=ABCD-EFGH', expiresIn: 600, interval: 5,
      });
    }
    if (url.pathname === '/v1/auth/device/token') {
      if (state.hold) await state.hold;
      if (state.deny) return json(400, { status: 'denied' });
      if (!state.approve) return json(202, { status: 'pending' });
      state.issued += 1;
      const issued = `oc_app_token${state.issued}`;
      const who = state.nextAccount ?? account();
      state.tokens.set(issued, who);
      return json(200, { status: 'approved', token: issued, device: { id: `dev_${state.issued}` }, account: who });
    }
    if (url.pathname === '/v1/account') {
      if (state.revoked.has(token) || !state.tokens.has(token)) return json(401, { error: 'token_revoked' });
      return json(200, { account: state.tokens.get(token) });
    }
    if (url.pathname === '/v1/instances/heartbeat') {
      if (state.beatHold) await state.beatHold;
      if (state.revoked.has(token) || !state.tokens.has(token)) return json(401, { error: 'token_revoked' });
      state.heartbeats.push({ token, body: JSON.parse(init.body) });
      return json(200, { ok: true, instance: { id: `inst_${token.replace('oc_app_', '')}` }, nextHeartbeatSec: 300, owner: { accountId: state.tokens.get(token).id, accessEpoch: 3 }, liveDeviceIds: state.liveDeviceIds, pushDevicesVersion: 'v1' });
    }
    if (url.pathname === '/v1/instances/self/relay-claim') {
      state.claims.push({ token, body: JSON.parse(init.body) });
      if (state.claimConflict) return json(409, { error: 'server_claimed' });
      return json(200, { ok: true, relayServerId: JSON.parse(init.body).publicKeyJwk.x });
    }
    const wake = url.pathname.match(/^\/v1\/instances\/([^/]+)\/wake$/);
    if (wake && method === 'POST') {
      state.wakes.push({ token, instanceId: wake[1] });
      return json(state.wakeAnswers.get(wake[1]) ?? 404, {});
    }
    if (url.pathname === '/v1/devices/self' && method === 'DELETE') {
      state.revoked.add(token);
      return json(200, { ok: true });
    }
    return json(404, { error: 'not_found' });
  };
  return { state, fetchImpl };
};

const setup = ({ apiUrl = STAGING, enterprise = false, dataDir = makeDataDir() } = {}) => {
  const api = fakeApi();
  const events = [];
  const options = {
    apiUrl, enterprise,
  };
  const runtime = createOpenChamberAccountRuntime({
    dataDir,
    resolveApiUrl: () => options.apiUrl,
    productionApiUrl: PRODUCTION,
    isEnterpriseMode: () => options.enterprise,
    watchPolicy: (onChange) => {
      options.policyChanged = onChange;
      return () => undefined;
    },
    fetchImpl: api.fetchImpl,
    device: { deviceName: 'mac', kind: 'desktop', platform: 'macos', appVersion: '1.0.0' },
    serverInstallId: async () => 'server-install-id',
    broadcast: (event) => events.push(event),
    now: () => options.clock ?? Date.now(),
    getRelayIdentity: async () => ({ serverId: 'srv_1', publicJwk: { kty: 'EC', crv: 'P-256', x: 'srv_1', y: 'y' }, sign: (message) => `sig:${message}` }),
  });
  const access = [];
  runtime.onAccess((event) => access.push(event));
  return { runtime, api, events, access, options, dataDir, file: path.join(dataDir, 'openchamber-account.json') };
};

const signIn = async (ctx, installId = null) => {
  vi.useFakeTimers();
  await ctx.runtime.startSignIn({ installId });
  ctx.api.state.approve = true;
  await vi.advanceTimersByTimeAsync(5_000);
  vi.useRealTimers();
};

describe('openchamber account runtime', () => {
  it('signs in through the device flow and keeps the token on the server only', async () => {
    const ctx = setup();
    vi.useFakeTimers();
    const started = await ctx.runtime.startSignIn({ installId: null });
    expect(started).toMatchObject({ userCode: 'ABCD-EFGH', state: 'waiting' });
    expect(ctx.api.state.startBodies[0]).toMatchObject({ kind: 'desktop', installId: 'server-install-id' });

    await vi.advanceTimersByTimeAsync(5_000);
    expect(ctx.runtime.status().accounts).toEqual([]);
    ctx.api.state.approve = true;
    await vi.advanceTimersByTimeAsync(5_000);

    const status = ctx.runtime.status();
    expect(status).toMatchObject({ available: true, apiHost: 'api-staging.example.test', production: false, signIn: null });
    expect(status.accounts.map((item) => item.email)).toEqual(['me@example.test']);
    expect(status.accounts[0].siteUrl).toBe('https://site.example.test');
    expect(fs.statSync(ctx.file).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(ctx.events)).not.toContain('oc_app_');
    expect(JSON.stringify(ctx.events)).not.toContain('oc_device_');
  });

  it('sends the install id the window passed instead of the server one', async () => {
    const ctx = setup();
    await ctx.runtime.startSignIn({ installId: 'desktop-install-id' });
    expect(ctx.api.state.startBodies[0].installId).toBe('desktop-install-id');
    ctx.runtime.stop();
  });

  it('reports a declined sign-in and stops asking', async () => {
    const ctx = setup();
    vi.useFakeTimers();
    await ctx.runtime.startSignIn({ installId: null });
    ctx.api.state.deny = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ctx.runtime.status().signIn?.state).toBe('denied');
    const polls = ctx.api.state.calls.filter((call) => call.path === '/v1/auth/device/token').length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ctx.api.state.calls.filter((call) => call.path === '/v1/auth/device/token').length).toBe(polls);
  });

  it('revokes the device of an approval that arrives after the sign-in was cancelled', async () => {
    const ctx = setup();
    vi.useFakeTimers();
    await ctx.runtime.startSignIn({ installId: null });
    let release;
    ctx.api.state.hold = new Promise((resolve) => { release = resolve; });
    ctx.api.state.approve = true;
    await vi.advanceTimersByTimeAsync(5_000);
    ctx.runtime.cancelSignIn();
    release();
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    await vi.waitFor(() => expect(ctx.api.state.revoked.has('oc_app_token1')).toBe(true));
    expect(ctx.runtime.status()).toMatchObject({ accounts: [], signIn: null });
  });

  it('signs out by itself when the site revokes the device', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.api.state.revoked.add('oc_app_token1');
    await ctx.runtime.refresh();
    expect(ctx.runtime.status().accounts).toEqual([]);
    expect(ctx.events.at(-1).properties.signedOutRemotely).toEqual(['me@example.test']);
    expect(fs.readFileSync(ctx.file, 'utf8')).not.toContain('oc_app_token1');
  });

  it('keeps the account while the service cannot be reached', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.api.state.offline = true;
    const status = await ctx.runtime.refresh();
    expect(status.accounts).toHaveLength(1);
    expect(status.reachable).toBe(false);
  });

  it('revokes the token on sign-out', async () => {
    const ctx = setup();
    await signIn(ctx);
    expect(await ctx.runtime.signOut('acc_1')).toEqual({ revoked: true });
    expect(ctx.api.state.revoked.has('oc_app_token1')).toBe(true);
    expect(ctx.runtime.status().accounts).toEqual([]);
    expect(fs.readFileSync(ctx.file, 'utf8')).not.toContain('oc_app_token1');
  });

  it('signs out offline at once and revokes the token on a later check', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.api.state.offline = true;
    expect(await ctx.runtime.signOut('acc_1')).toEqual({ revoked: false });
    expect(ctx.runtime.status().accounts).toEqual([]);
    ctx.api.state.offline = false;
    await ctx.runtime.refresh();
    expect(ctx.api.state.revoked.has('oc_app_token1')).toBe(true);
    expect(fs.readFileSync(ctx.file, 'utf8')).not.toContain('oc_app_token1');
  });

  it('replaces the device when the same account signs in again', async () => {
    const ctx = setup();
    await signIn(ctx);
    await signIn(ctx);
    expect(ctx.runtime.status().accounts).toHaveLength(1);
    await ctx.runtime.refresh();
    expect(ctx.api.state.revoked.has('oc_app_token1')).toBe(true);
    expect(ctx.api.state.revoked.has('oc_app_token2')).toBe(false);
  });

  it('never sends a token to another account service', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.options.apiUrl = PRODUCTION;
    ctx.api.state.calls.length = 0;
    await ctx.runtime.refresh();
    expect(ctx.runtime.status()).toMatchObject({ accounts: [], production: true });
    expect(ctx.api.state.calls).toEqual([]);
    ctx.options.apiUrl = STAGING;
    expect(ctx.runtime.status().accounts).toHaveLength(1);
  });

  it('turns off in enterprise mode without calling the service', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.options.enterprise = true;
    ctx.api.state.calls.length = 0;
    expect(ctx.runtime.status()).toEqual({ available: false, reason: 'enterprise_mode' });
    await expect(ctx.runtime.startSignIn({ installId: null })).rejects.toMatchObject({ reason: 'enterprise_mode' });
    await expect(ctx.runtime.signOut('acc_1')).rejects.toMatchObject({ reason: 'enterprise_mode' });
    await ctx.runtime.refresh();
    expect(ctx.runtime.avatar('acc_1')).toBeNull();
    expect(ctx.api.state.calls).toEqual([]);
  });

  it('is absent when the build names no account service', () => {
    const ctx = setup({ apiUrl: null });
    expect(ctx.runtime.status()).toEqual({ available: false, reason: 'not_launched' });
  });

  it('keeps an unreadable credentials file aside instead of overwriting it', async () => {
    const dataDir = makeDataDir();
    fs.writeFileSync(path.join(dataDir, 'openchamber-account.json'), '{"version": 99}');
    const ctx = setup({ dataDir });
    await signIn(ctx);
    const aside = fs.readdirSync(dataDir).filter((name) => name.startsWith('openchamber-account.json.unreadable-'));
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(dataDir, aside[0]), 'utf8')).toBe('{"version": 99}');
    expect(ctx.runtime.status().accounts).toHaveLength(1);
  });
});

describe('the machine and its owner', () => {
  it('beats for the first account, claims the relay and reports the live devices', async () => {
    const ctx = setup();
    await signIn(ctx, 'install-id-1234');
    await vi.waitFor(() => expect(ctx.api.state.claims).toHaveLength(1));
    const beat = ctx.api.state.heartbeats[0];
    expect(beat.body).toMatchObject({ name: 'mac', platform: 'macos', version: '1.0.0', installId: 'install-id-1234' });
    expect(ctx.api.state.claims[0].body.sig).toMatch(/^sig:\d+\.claim\.srv_1\.dev_1$/);
    expect(ctx.runtime.status().machine).toEqual({ instanceId: 'inst_token1', relay: 'claimed' });
    expect(ctx.access).toContainEqual({ type: 'reconcile', reconcile: { accountId: 'acc_1', liveDeviceIds: ['dev_9'], accessEpoch: 3 } });
    expect(ctx.runtime.lease()).toMatchObject({ accountId: 'acc_1', accessEpoch: 3, liveDeviceIds: ['dev_9'] });
  });

  it('keeps the first account as owner and hands the machine over when it signs out', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.api.state.nextAccount = account('acc_2', 'second@example.test');
    await signIn(ctx);
    const owners = () => ctx.runtime.status().accounts.map((item) => [item.id, item.owner]);
    expect(owners()).toEqual([['acc_1', true], ['acc_2', false]]);
    await ctx.runtime.signOut('acc_1');
    expect(owners()).toEqual([['acc_2', true]]);
    expect(ctx.access).toContainEqual({ type: 'gone', accountId: 'acc_1' });
    await vi.waitFor(() => expect(ctx.api.state.heartbeats.at(-1).token).toBe('oc_app_token2'));
  });

  it('signs the owner out when the heartbeat is refused', async () => {
    const ctx = setup();
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.api.state.heartbeats).toHaveLength(2));
    ctx.api.state.revoked.add('oc_app_token1');
    await ctx.runtime.refresh();
    expect(ctx.runtime.status().accounts).toEqual([]);
    expect(ctx.access).toContainEqual({ type: 'gone', accountId: 'acc_1' });
    expect(ctx.runtime.lease()).toBeNull();
  });

  const holdBeats = (ctx) => {
    let release;
    ctx.api.state.beatHold = new Promise((resolve) => { release = resolve; });
    return () => {
      ctx.api.state.beatHold = null;
      release();
    };
  };

  it('runs one more heartbeat after the current one when asked while it is in flight', async () => {
    const ctx = setup();
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.api.state.claims).toHaveLength(1));
    const before = ctx.api.state.calls.filter((call) => call.path === '/v1/instances/heartbeat').length;
    const release = holdBeats(ctx);
    const first = ctx.runtime.refresh();
    ctx.runtime.endpointsChanged();
    ctx.runtime.endpointsChanged();
    release();
    await first;
    expect(ctx.api.state.calls.filter((call) => call.path === '/v1/instances/heartbeat').length - before).toBe(2);
  });

  it('drops the answer of a heartbeat whose owner signed out while it was in flight', async () => {
    const ctx = setup();
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.api.state.claims).toHaveLength(1));
    ctx.access.length = 0;
    const release = holdBeats(ctx);
    const pending = ctx.runtime.refresh();
    await vi.waitFor(() => expect(ctx.api.state.calls.at(-1).path).toBe('/v1/instances/heartbeat'));
    ctx.api.state.offline = true;
    await ctx.runtime.signOut('acc_1');
    ctx.api.state.offline = false;
    release();
    await pending;
    expect(ctx.access).toEqual([{ type: 'gone', accountId: 'acc_1' }]);
    expect(ctx.runtime.lease()).toBeNull();
  });

  it('starts beating again when enterprise mode turns off', async () => {
    const ctx = setup({ enterprise: true });
    ctx.runtime.start();
    ctx.options.enterprise = false;
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.api.state.heartbeats).toHaveLength(2));
    ctx.options.enterprise = true;
    await ctx.runtime.refresh();
    expect(ctx.api.state.heartbeats).toHaveLength(2);
    ctx.options.enterprise = false;
    ctx.options.policyChanged();
    await vi.waitFor(() => expect(ctx.api.state.heartbeats).toHaveLength(3));
    ctx.runtime.stop();
  });

  it('marks the relay as taken when another account holds it and asks again only after five minutes', async () => {
    const ctx = setup();
    ctx.api.state.claimConflict = true;
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.runtime.status().machine?.relay).toBe('conflict'));
    ctx.options.clock = Date.now() + 60_000;
    await ctx.runtime.refresh();
    await ctx.runtime.refresh();
    expect(ctx.api.state.claims).toHaveLength(1);
    ctx.options.clock += 5 * 60_000;
    ctx.api.state.claimConflict = false;
    await ctx.runtime.refresh();
    expect(ctx.api.state.claims).toHaveLength(2);
    expect(ctx.runtime.status().machine?.relay).toBe('claimed');
    ctx.options.clock += 60 * 60_000;
    await ctx.runtime.refresh();
    expect(ctx.api.state.claims).toHaveLength(2);
  });

  it('reports the lease as lapsed when enterprise mode turns on', async () => {
    const ctx = setup();
    ctx.runtime.start();
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.runtime.lease()).not.toBeNull());
    await ctx.runtime.refresh();
    ctx.options.enterprise = true;
    ctx.options.policyChanged();
    expect(ctx.access).toContainEqual({ type: 'lapsed', accountId: 'acc_1' });
    ctx.runtime.stop();
  });

  it('reports the lease as lapsed once seven days pass without a heartbeat', async () => {
    const ctx = setup();
    await signIn(ctx);
    await vi.waitFor(() => expect(ctx.runtime.lease()).not.toBeNull());
    vi.useFakeTimers();
    ctx.options.clock = Date.now();
    await ctx.runtime.refresh();
    expect(ctx.access.some((event) => event.type === 'lapsed')).toBe(false);
    ctx.options.clock += 7 * 24 * 60 * 60_000 + 1;
    await vi.advanceTimersByTimeAsync(7 * 24 * 60 * 60_000 + 2);
    expect(ctx.runtime.lease()).toBeNull();
    expect(ctx.access).toContainEqual({ type: 'lapsed', accountId: 'acc_1' });
  });
});

describe('the wake route', () => {
  const wakeThrough = (ctx) => {
    const app = express();
    registerOpenChamberAccountRoutes(app, ctx.runtime, () => false);
    return (instanceId) => request(app).post('/api/openchamber-account/wake').send({ instanceId });
  };

  it('answers 404 without a signed-in account and asks the service nothing', async () => {
    const ctx = setup();
    const response = await wakeThrough(ctx)('inst_2');
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('not_signed_in');
    expect(ctx.api.state.wakes).toEqual([]);
  });

  it('passes on the answer of the account service', async () => {
    const ctx = setup();
    await signIn(ctx);
    ctx.api.state.wakeAnswers.set('inst_2', 202);
    ctx.api.state.wakeAnswers.set('inst_busy', 429);
    const wake = wakeThrough(ctx);

    expect((await wake('inst_2')).status).toBe(202);
    expect(ctx.api.state.wakes).toEqual([{ token: 'oc_app_token1', instanceId: 'inst_2' }]);
    expect((await wake('inst_busy')).status).toBe(429);
    expect((await wake('inst_gone')).status).toBe(404);
    ctx.api.state.offline = true;
    expect((await wake('inst_2')).status).toBe(502);
    ctx.runtime.stop();
  });
});

describe('account service address', () => {
  it('has no accounts before launch unless a build names a service', () => {
    expect(resolveAccountApiUrl({})).toBeNull();
    expect(resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'https://api-staging.openchamber.dev/' })).toBe('https://api-staging.openchamber.dev');
    expect(resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'http://localhost:8787' })).toBe('http://localhost:8787');
  });

  it('refuses a plain-http service off this machine', () => {
    expect(resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'http://api.example.test' })).toBeNull();
    expect(resolveAccountApiUrl({ OPENCHAMBER_ACCOUNT_API_URL: 'not a url' })).toBeNull();
  });
});
