import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveAccountApiUrl } from './endpoint.js';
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
      state.tokens.set(issued, account());
      return json(200, { status: 'approved', token: issued, device: { id: `dev_${state.issued}` }, account: account() });
    }
    if (url.pathname === '/v1/account') {
      if (state.revoked.has(token) || !state.tokens.has(token)) return json(401, { error: 'token_revoked' });
      return json(200, { account: state.tokens.get(token) });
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
    watchPolicy: () => () => undefined,
    fetchImpl: api.fetchImpl,
    device: { deviceName: 'mac', kind: 'desktop', platform: 'macos', appVersion: '1.0.0' },
    serverInstallId: async () => 'server-install-id',
    broadcast: (event) => events.push(event),
  });
  return { runtime, api, events, options, dataDir, file: path.join(dataDir, 'openchamber-account.json') };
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
