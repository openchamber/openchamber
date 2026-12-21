import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { createLimitFailoverRuntime } from '../limit-failover/runtime.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { SERVICE_MARKS_MAX, SERVICE_MARK_RATE_MAX } from '@openchamber/sdk';

import { enterpriseBlockedCapabilities } from './enterprise.js';
import { createGuestMarks } from './marks.js';
import { createProviderAccounts, registerProviderAccountRoutes } from './provider-accounts.js';
import { createServiceHostApi } from './service-host-api.js';

const row = (overrides = {}) => ({
  id: 'desk',
  name: 'Desk',
  enabled: true,
  service: { entry: 'service/main.js', runtime: 'host' },
  sessionControl: { content: true },
  instructions: true,
  capabilityGrants: ['service', 'transcript', 'sessionControl', 'instructions'],
  ...overrides,
});

const harness = (guest = row(), overrides = {}) => {
  const control = {
    resolveSessionDirectory: vi.fn(async () => '/repo'),
    execute: vi.fn(async () => ({ sessionId: 'ses_1', directory: '/repo', messages: [{ text: 'last' }], sessionStatus: { type: 'busy' } })),
    stopSession: vi.fn(async () => true),
    answerPermission: vi.fn(async () => {}),
    answerForm: vi.fn(async () => {}),
    dismissOpenForms: vi.fn(async () => {}),
  };
  const instructions = { set: vi.fn(async () => {}) };
  const emitToFrames = vi.fn();
  const setConfigurationNote = vi.fn();
  const guestIdOfToken = (token) => (token === 'live-token' ? 'desk' : null);
  const marks = createGuestMarks({ guestIdOfToken });
  const api = createServiceHostApi({
    listGuests: async () => [guest],
    control,
    instructions,
    readSettings: async () => ({ key: 'secret' }),
    emitToFrames,
    setConfigurationNote,
    marks,
    guestIdOfToken,
    ...overrides,
  });
  const call = (method, input, bearer = 'live-token') => api.serve({ bearer, body: { method, input } });
  return { api, control, instructions, emitToFrames, setConfigurationNote, marks, call };
};

describe('provider account host calls', () => {
  const primary = { id: 'cred_primary', label: 'Primary', plan: null, active: true };
  const spare = { id: 'cred_spare', label: 'Spare', plan: null, active: false };
  const activation = { providerId: 'openai', accountId: spare.id, expectedActiveAccountId: primary.id };
  const provider = { id: 'openai', name: 'OpenAI' };
  const approved = row({ providerAccounts: true, capabilityGrants: [...row().capabilityGrants, 'providerAccounts'] });

  const setup = (guest = approved, { onCredentialRead = () => {}, onActivate = () => {}, switchAccount = true } = {}) => {
    let active = primary.id;
    const stored = [
      { id: primary.id, label: primary.label, integrationID: 'openai-login', value: { type: 'oauth', access: 'secret-access', refresh: 'secret-refresh', metadata: { plan: 'Team', private: 'secret-metadata' } } },
      { id: spare.id, label: spare.label, integrationID: 'openai-login', value: { type: 'key', key: 'secret-key' } },
      { id: 'cred_mcp', label: 'MCP login', integrationID: 'mcp_test', value: { type: 'oauth', access: 'mcp-secret' } },
    ];
    const upstream = vi.fn(async (input, init) => {
      const request = new Request(input, init);
      request.signal.throwIfAborted();
      const pathname = new URL(request.url).pathname;
      if (pathname === '/api/plugin') return Response.json({ location: {}, data: [{ id: 'ready' }] });
      if (pathname === '/api/provider') {
        return Response.json({ location: {}, data: [{ ...provider, integrationID: 'openai-login' }, { id: 'no-stored-login', name: 'No stored login' }] });
      }
      if (pathname === '/api/credential') {
        await onCredentialRead(active);
        return Response.json({ data: stored.map((account) => ({ ...account, active: account.id === active })) });
      }
      if (request.method === 'POST' && /^\/api\/credential\/[^/]+\/activate$/.test(pathname)) {
        if (switchAccount) active = pathname.split('/')[3];
        onActivate();
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', upstream);
    const providerAccounts = createProviderAccounts({
      buildOpenCodeUrl: () => 'http://localhost:4096',
      getOpenCodeAuthHeaders: () => ({}),
      getDefaultDirectory: async () => '/repo',
      getAccountWrites: () => failover,
    });
    // Limit failover's queue for real, so extension writes order against failover decisions.
    const failover = createLimitFailoverRuntime({
      path,
      instanceDir: os.tmpdir(),
      readSettings: async () => ({ accountSwitchProviders: [provider.id] }),
      authorizeRequest: () => true,
    });
    vi.spyOn(failover, 'noteAccountSwitch');
    // What the failover plugin's own write does inside OpenCode.
    const pluginActivates = (id) => { active = id; };
    return { ...harness(guest, { providerAccounts }), providerAccounts, upstream, failover, pluginActivates };
  };
  const storedState = (activeId) => ({
    ...provider,
    accounts: [primary, spare].map((account) => ({ ...account, active: account.id === activeId })),
  });
  const quotaReport = (activeCredentialID) => ({
    sessionID: 'ses_1',
    providerID: provider.id,
    modelID: 'model',
    error: { type: 'provider.quota', message: 'usage limit reached' },
    proposed: { retry: false },
    credentials: [primary, spare],
    activeCredentialID,
  });

  afterEach(() => vi.unstubAllGlobals());

  test('requires the current declaration and the grant even with OpenCode read access', async () => {
    for (const guest of [
      row({ service: { ...row().service, provides: ['opencode'] }, capabilityGrants: [...row().capabilityGrants, 'opencode'] }),
      row({ providerAccounts: true }),
      row({ capabilityGrants: approved.capabilityGrants }),
    ]) {
      const { call, upstream } = setup(guest);
      expect(await call('providerAccounts.list', {})).toMatchObject({ status: 403 });
      expect(await call('providerAccounts.activate', activation)).toMatchObject({ status: 403 });
      expect(upstream).not.toHaveBeenCalled();
    }
  });

  test('lists only model-provider accounts and safe metadata, with no plan read from undocumented credential metadata', async () => {
    const { call } = setup();
    expect(await call('providerAccounts.list', {})).toEqual({
      status: 200, body: { result: { providers: [storedState(primary.id)] } },
    });
  });

  test('confirms the actual selection after switching and refuses accounts outside the provider', async () => {
    const { call, failover } = setup();
    expect(await call('providerAccounts.activate', { ...activation, accountId: 'cred_mcp' })).toMatchObject({ status: 404 });
    expect(await call('providerAccounts.activate', { providerId: provider.id, accountId: spare.id })).toEqual({
      status: 200, body: { result: { status: 'activated', provider: storedState(spare.id) } },
    });
    expect(await call('providerAccounts.activate', { ...activation, expectedActiveAccountId: spare.id })).toMatchObject({ status: 200 });
    expect(failover.noteAccountSwitch.mock.calls).toEqual([[spare.id]]);
  });

  test('refuses a stale switch after limit failover leaves a different account active', async () => {
    const { call, pluginActivates } = setup();
    pluginActivates(spare.id);
    expect(await call('providerAccounts.activate', { ...activation, accountId: primary.id })).toEqual({
      status: 200, body: { result: { status: 'stale', provider: storedState(spare.id) } },
    });
    expect(await call('providerAccounts.list', {})).toMatchObject({ body: { result: { providers: [storedState(spare.id)] } } });
  });

  test('overlapping switches from the same view cannot both apply', async () => {
    const { call } = setup();
    const outcomes = await Promise.all([
      call('providerAccounts.activate', activation),
      call('providerAccounts.activate', { ...activation, accountId: primary.id }),
    ]);
    expect(outcomes[0].body.result.status).toBe('activated');
    expect(outcomes[1].body.result).toEqual({ status: 'stale', provider: storedState(spare.id) });
  });

  test('an extension switch waits until the failover plugin settles its account write', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { call, failover, pluginActivates, upstream } = setup();
      const decision = await failover.decide(quotaReport(primary.id));
      expect(decision).toMatchObject({ action: 'use-credential', credentialID: spare.id });
      const switching = call('providerAccounts.activate', { ...activation, accountId: spare.id, expectedActiveAccountId: primary.id });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(upstream.mock.calls.some(([url]) => new URL(url).pathname === '/api/provider')).toBe(true);
      expect(upstream.mock.calls.some(([url]) => new URL(url).pathname === '/api/credential')).toBe(false);
      pluginActivates(spare.id);
      failover.settle(decision.ticket, true);
      // The extension's view is stale now, so it writes nothing over the failover switch.
      expect(await switching).toEqual({ status: 200, body: { result: { status: 'stale', provider: storedState(spare.id) } } });
      expect(upstream.mock.calls.some(([url, init]) => new Request(url, init).method === 'POST')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  test('an extension switch queued behind a failover switch that never settles gives up without writing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { call, failover, upstream } = setup();
      await failover.decide(quotaReport(primary.id));
      const switching = call('providerAccounts.activate', activation);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await switching).toMatchObject({ status: 502, body: { error: { code: 'PROVIDER_ACCOUNTS_UNAVAILABLE' } } });
      expect(upstream.mock.calls.some(([url, init]) => new Request(url, init).method === 'POST')).toBe(false);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  test('a failover decision waits for an extension switch already in progress, and then gives the session a retry on it', async () => {
    const confirming = Promise.withResolvers();
    const release = Promise.withResolvers();
    const { call, failover } = setup(approved, {
      onCredentialRead: (active) => {
        if (active !== spare.id) return;
        confirming.resolve();
        return release.promise;
      },
    });
    const switched = call('providerAccounts.activate', activation);
    await confirming.promise;
    // The plugin read the account after the extension's write, before the host confirmed it.
    const decision = failover.decide(quotaReport(spare.id));
    release.resolve();
    expect(await switched).toMatchObject({ body: { result: { status: 'activated' } } });
    // Decided before the confirmation, the report would have blamed the new account and switched back.
    expect(await decision).toEqual({ action: 'retry' });
  });

  const credentialRoute = (providerAccounts) => {
    let handler;
    registerProviderAccountRoutes({ use: (mount, run) => { expect(mount).toBe('/api'); handler = run; } }, providerAccounts);
    const request = (path, { destroyed = false } = {}) => {
      const res = Object.assign(new EventEmitter(), { destroyed });
      const passed = vi.fn();
      const answer = new Promise((resolve) => {
        const finish = (body) => { resolve({ status: res.statusCode ?? 200, body }); res.emit('close'); return res; };
        res.status = (code) => { res.statusCode = code; return res; };
        res.json = finish;
        res.end = () => finish(undefined);
      });
      const done = handler({ method: 'POST', url: path }, res, passed);
      return { answer, leave: () => res.emit('close'), done, passed };
    };
    return Object.assign((credentialID, options) => request(`/credential/${credentialID}/activate`, options), { request });
  };
  const posts = (upstream) => upstream.mock.calls.filter(([url, init]) => new Request(url, init).method === 'POST');

  test('a Settings switch waits for a failover switch to settle, then writes the account the user picked', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { providerAccounts, failover, pluginActivates, upstream } = setup();
      const decision = await failover.decide(quotaReport(primary.id));
      expect(decision).toMatchObject({ action: 'use-credential', credentialID: spare.id });
      const switching = credentialRoute(providerAccounts)(primary.id);
      await vi.advanceTimersByTimeAsync(1_000);
      // Written now, the plugin's write would undo it a moment later.
      expect(upstream).not.toHaveBeenCalled();
      pluginActivates(spare.id);
      failover.settle(decision.ticket, true);
      expect(await switching.answer).toEqual({ status: 204, body: undefined });
      expect(await providerAccounts.list()).toEqual([storedState(primary.id)]);
      expect(failover.noteAccountSwitch.mock.calls).toEqual([[primary.id]]);
      // The session that hit the limit on the old account gets one retry on the user's pick.
      expect(await failover.decide({ ...quotaReport(primary.id), sessionID: 'ses_2' })).toEqual({ action: 'retry' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('a Settings switch whose client left, while it waited or before the handler ran, writes nothing', async () => {
    const { providerAccounts, failover, upstream } = setup();
    const activate = credentialRoute(providerAccounts);
    const decision = await failover.decide(quotaReport(primary.id));
    const waiting = activate(spare.id);
    waiting.leave();
    // Gone during authentication: its close event fired before the handler listened.
    const early = activate(spare.id, { destroyed: true });
    failover.settle(decision.ticket, false);
    await Promise.all([waiting.done, early.done]);
    expect(posts(upstream)).toEqual([]);
  });

  test('every spelling of the activation path OpenCode accepts joins the queue', async () => {
    const { providerAccounts, upstream } = setup();
    const { request } = credentialRoute(providerAccounts);
    // Paths below the authenticated /api mount, as the proxy forwards them after its rewrites.
    for (const path of ['//credential//cred_gone//activate/', '/Credential/cred_gone/Activate', '/%63redential/cred_gone/%61ctivate', '/credential/cred_gone/activate;foo?x=1']) {
      expect(await request(path).answer).toMatchObject({ status: 404 });
    }
    for (const path of ['/credential/cred_gone', '/credential/cred_gone/activate/x', '/credential/activate', '/api/credential/cred_gone/activate']) {
      const forwarded = request(path);
      await forwarded.done;
      expect(forwarded.passed).toHaveBeenCalled();
    }
    expect(posts(upstream)).toEqual([]);
  });

  test('the credential activation route answers missing, already active and switched accounts', async () => {
    const { providerAccounts, failover, upstream } = setup();
    const activate = credentialRoute(providerAccounts);
    expect(await activate('cred_gone').answer).toMatchObject({ status: 404 });
    expect(await activate(primary.id).answer).toEqual({ status: 204, body: undefined });
    expect(posts(upstream)).toEqual([]);
    expect(await activate(spare.id).answer).toEqual({ status: 204, body: undefined });
    expect(failover.noteAccountSwitch.mock.calls).toEqual([[spare.id]]);
  });

  test('the credential activation route answers a failed switch without OpenCode text', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { providerAccounts } = setup(approved, { onActivate: () => { throw Object.assign(new Error('sk-leaked'), { name: 'sk-leaked' }); } });
      const answer = await credentialRoute(providerAccounts)(spare.id).answer;
      expect(answer.status).toBe(502);
      expect(JSON.stringify([answer, warn.mock.calls])).not.toContain('sk-leaked');
    } finally {
      warn.mockRestore();
    }
  });

  test('a 204 from OpenCode does not confirm that the target is active', async () => {
    const { call } = setup(approved, { switchAccount: false });
    expect(await call('providerAccounts.activate', activation)).toMatchObject({ status: 502, body: { error: { code: 'PROVIDER_ACCOUNTS_UNAVAILABLE' } } });
  });

  test('a failed credential read logs the operation and a safe reason, never the upstream text', async () => {
    const leaked = 'sk-leaked-credential-value';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const [failure, reason] of [
        [new SyntaxError(`Unexpected token in JSON at {"key":"${leaked}"`), 'OpenCode SyntaxError'],
        [Object.assign(new Error(`cannot read ${leaked}`), { _tag: 'UnknownError', status: 500 }), 'OpenCode UnknownError (status 500)'],
      ]) {
        warn.mockClear();
        const decoderFailure = async () => { throw failure; };
        const { call } = harness(approved, { providerAccounts: { list: decoderFailure, activate: decoderFailure } });
        for (const [method, input] of [['providerAccounts.list', {}], ['providerAccounts.activate', activation]]) {
          const answer = await call(method, input);
          expect(answer).toEqual({ status: 502, body: { error: { code: 'PROVIDER_ACCOUNTS_UNAVAILABLE', message: 'OpenChamber could not read or confirm the provider accounts.' } } });
        }
        expect(warn.mock.calls).toEqual([
          [`[service-host] providerAccounts.list failed: ${reason}`],
          [`[service-host] providerAccounts.activate failed: ${reason}`],
        ]);
      }
    } finally {
      warn.mockRestore();
    }
  });

  test('dropping effective grants during a credential read prevents disclosure and writes', async () => {
    for (const [method, input] of [['providerAccounts.list', {}], ['providerAccounts.activate', activation]]) {
      const guest = { ...approved };
      const { call, upstream } = setup(guest, {
        onCredentialRead: () => { guest.capabilityGrants = []; },
      });
      expect(await call(method, input)).toMatchObject({ status: 403, body: { error: { code: 'DISABLED' } } });
      expect(upstream.mock.calls.some(([url, init]) => new Request(url, init).method === 'POST')).toBe(false);
    }
  });
});

describe('a Go key picked in Settings', () => {
  const signIn = { id: 'cred_console', label: 'Default', integrationID: 'opencode', value: { type: 'oauth', access: 'console-access' } };
  const goKey = { id: 'cred_go_key', label: 'Go key', integrationID: 'opencode-go', value: { type: 'key', key: 'go-secret' } };

  // An OpenCode with one Console sign-in and one Go key stored under Go's own integration.
  const setup = ({ goServedBy, signedIn = true }) => {
    const stored = [...(signedIn ? [{ ...signIn, active: true }] : []), { ...goKey, active: false }, { ...goKey, id: 'cred_go_other', active: true }];
    const activate = (id) => {
      const picked = stored.find((entry) => entry.id === id);
      for (const entry of stored) if (entry.integrationID === picked.integrationID) entry.active = entry === picked;
    };
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const request = new Request(input, init);
      const [, , group, id, action] = new URL(request.url).pathname.split('/');
      if (group === 'plugin') return Response.json({ location: {}, data: [{ id: 'ready' }] });
      if (group === 'provider') {
        if (goServedBy === null) return new Response(null, { status: 500 });
        return Response.json({ location: {}, data: [{ id: 'opencode-go', name: 'OpenCode Go', integrationID: goServedBy }] });
      }
      if (group !== 'credential') return new Response(null, { status: 404 });
      if (request.method === 'GET') return Response.json({ data: stored });
      if (request.method === 'DELETE') {
        stored.splice(stored.findIndex((entry) => entry.id === id), 1);
        return new Response(null, { status: 204 });
      }
      if (action === 'activate') {
        activate(id);
        return new Response(null, { status: 204 });
      }
      const created = { id: 'cred_moved', active: false, ...(await request.json()) };
      delete created.activate;
      stored.push(created);
      activate(created.id);
      return Response.json({ data: created });
    }));
    const failover = createLimitFailoverRuntime({ path, instanceDir: os.tmpdir(), readSettings: async () => ({}), authorizeRequest: () => true });
    vi.spyOn(failover, 'noteAccountSwitch');
    const providerAccounts = createProviderAccounts({
      buildOpenCodeUrl: () => 'http://localhost:4096',
      getOpenCodeAuthHeaders: () => ({}),
      getDefaultDirectory: async () => '/repo',
      getAccountWrites: () => failover,
    });
    return { stored, failover, pick: (id) => providerAccounts.activateForUser(id, new AbortController().signal) };
  };
  const accounts = (stored) => stored.map(({ id, integrationID, label, active }) => ({ id, integrationID, label, active }));

  afterEach(() => vi.unstubAllGlobals());

  test('joins the Console accounts and becomes the active one while a Console account serves OpenCode Go', async () => {
    const { stored, failover, pick } = setup({ goServedBy: 'opencode' });
    expect(await pick(goKey.id)).toBe('switched');
    // OpenCode reads Go's credentials from the Console integration now, so the key moved there with its name.
    expect(accounts(stored)).toEqual([
      { id: signIn.id, integrationID: 'opencode', label: 'Default', active: false },
      { id: 'cred_go_other', integrationID: 'opencode-go', label: 'Go key', active: true },
      { id: 'cred_moved', integrationID: 'opencode', label: 'Go key', active: true },
    ]);
    expect(stored[2].value).toEqual(goKey.value);
    expect(failover.noteAccountSwitch.mock.calls).toEqual([['cred_moved']]);
  });

  test('switches among Go\'s own keys while OpenCode Go reads its own integration, signed in to the Console or not', async () => {
    for (const signedIn of [true, false]) {
      // With no Console sign-in the answer needs no provider list, so an OpenCode that cannot give one still switches.
      const { stored, pick } = setup({ goServedBy: signedIn ? 'opencode-go' : null, signedIn });
      expect(await pick(goKey.id)).toBe('switched');
      expect(accounts(stored).filter(({ integrationID }) => integrationID === 'opencode-go')).toEqual([
        { id: goKey.id, integrationID: 'opencode-go', label: 'Go key', active: true },
        { id: 'cred_go_other', integrationID: 'opencode-go', label: 'Go key', active: false },
      ]);
    }
  });

  test('fails the pick, and does not call it switched, when OpenCode cannot say who serves Go', async () => {
    const { stored, pick } = setup({ goServedBy: null });
    await expect(pick(goKey.id)).rejects.toThrow();
    expect(accounts(stored).find(({ id }) => id === goKey.id)).toMatchObject({ integrationID: 'opencode-go', active: false });
  });
});

describe('service host calls', () => {
  test('refuses a bearer no running service holds, before the body is read', () => {
    const { api } = harness();
    expect(api.refusal('stale')).toMatchObject({ status: 401 });
    expect(api.refusal('live-token')).toBeNull();
  });

  test('starts a session through the control service and answers its id', async () => {
    const { call, control } = harness();
    const answer = await call('sessions.start', { prompt: 'hi', directory: '/repo' });
    expect(control.execute).toHaveBeenCalledWith('session.create', { prompt: 'hi', directory: '/repo' }, undefined, { startedByExtension: 'desk' });
    expect(answer).toEqual({ status: 200, body: { result: { sessionId: 'ses_1', directory: '/repo' } } });
  });

  test('reads a session in its own folder', async () => {
    const { call, control } = harness();
    await call('sessions.status', { sessionId: 'ses_1' });
    expect(control.resolveSessionDirectory).toHaveBeenCalledWith('ses_1');
    expect(control.execute).toHaveBeenCalledWith('session.status', { sessionId: 'ses_1' }, '/repo');
  });

  test('says so when the session is gone', async () => {
    const { call, control } = harness();
    control.resolveSessionDirectory.mockResolvedValueOnce(null);
    expect(await call('sessions.status', { sessionId: 'ses_gone' })).toMatchObject({ status: 404 });
  });

  test('tells the service why a call was refused', async () => {
    const { call, control } = harness();
    control.execute.mockRejectedValueOnce(new OpenChamberControlError('This folder is not trusted', 403));
    expect(await call('sessions.start', { prompt: 'go' })).toMatchObject({ status: 403, body: { error: { message: 'This folder is not trusted' } } });
  });

  test('stops a service that sends prompts without end, new session or not', async () => {
    const { call } = harness();
    for (let index = 0; index < 30; index += 1) expect((await call('sessions.start', { prompt: 'go' })).status).toBe(200);
    for (let index = 0; index < 30; index += 1) expect((await call('sessions.send', { sessionId: 'ses_1', prompt: 'go' })).status).toBe(200);
    for (const refused of [await call('sessions.start', { prompt: 'go' }), await call('sessions.send', { sessionId: 'ses_1', prompt: 'go' })]) {
      expect(refused.status).toBe(429);
      expect(refused.body.error.code).toBe('TOO_MANY_PROMPTS');
    }
  });

  test('bounds how often a service changes its status', async () => {
    const { call, setConfigurationNote } = harness();
    for (let index = 0; index < 30; index += 1) expect((await call('status.set', { needsConfiguration: `note ${index}` })).status).toBe(200);
    expect((await call('status.set', { needsConfiguration: 'one more' })).status).toBe(429);
    expect(setConfigurationNote).toHaveBeenCalledTimes(30);
  });

  test('refuses every call of a paused extension, whatever the running process holds', async () => {
    const { call, control } = harness(row({ enabled: false }));
    expect(await call('sessions.send', { sessionId: 'ses_1', prompt: 'hi' })).toMatchObject({ status: 403, body: { error: { code: 'DISABLED' } } });
    expect(control.execute).not.toHaveBeenCalled();
  });

  test('refuses an extension whose approval no longer covers what it asks for', async () => {
    const { call, control } = harness(row({ capabilityGrants: ['service'] }));
    expect(await call('sessions.start', { prompt: 'hi' })).toMatchObject({ status: 403, body: { error: { code: 'DISABLED' } } });
    expect(control.execute).not.toHaveBeenCalled();
  });

  test('a reply needs the transcript grant on top of session control', async () => {
    const guest = row({ sessionControl: {}, capabilityGrants: ['service', 'sessionControl', 'instructions'] });
    const { call, control } = harness(guest);
    expect(await call('sessions.lastReply', { sessionId: 'ses_1' })).toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(control.execute).not.toHaveBeenCalled();
  });

  test('a retry with nothing to send says so', async () => {
    const control = { resolveSessionDirectory: async () => '/repo', execute: vi.fn(async () => ({ messages: [] })) };
    const { call } = harness(row(), { control });
    expect(await call('sessions.retry', { sessionId: 'ses_1' })).toMatchObject({ status: 409, body: { error: { code: 'NOTHING_TO_RETRY' } } });
  });

  test('a retry resends the last prompt the user typed, never an attachment that came after it', async () => {
    const messages = [{ role: 'user', text: 'Fix the login' }, { role: 'user', text: 'The user selected this fragment', attached: true }];
    const control = { resolveSessionDirectory: async () => '/repo', execute: vi.fn(async (action, input) => (action === 'session.messages' ? { messages: messages.slice(-input.limit) } : { ok: true })) };
    const { call } = harness(row(), { control });
    await call('sessions.retry', { sessionId: 'ses_1' });
    expect(control.execute).toHaveBeenCalledWith('session.send', { sessionId: 'ses_1', prompt: 'Fix the login' });
  });

  test('a call that does not parse never runs', async () => {
    const { call, control } = harness();
    expect(await call('sessions.start', { prompt: '' })).toMatchObject({ status: 400 });
    expect(await call('sessions.start', { prompt: 'hi', projectId: 'p', directory: '/repo' })).toMatchObject({ status: 400 });
    expect(await call('sessions.delete', {})).toMatchObject({ status: 400 });
    expect(control.execute).not.toHaveBeenCalled();
  });

  test('a session failure tells the service only what the control service meant for callers', async () => {
    const control = { dismissOpenForms: async () => {}, execute: vi.fn(async () => { throw Object.assign(new Error('secret path /x'), { status: 500 }); }) };
    const { call } = harness(row(), { control });
    const answer = await call('sessions.send', { sessionId: 'ses_1', prompt: 'hi' });
    expect(answer.status).toBe(500);
    expect(JSON.stringify(answer)).not.toContain('secret path');
  });

  test('panel events past the rate are refused and do not reach the frames', async () => {
    let at = 0;
    const { call, emitToFrames } = harness(row(), { now: () => at });
    const answers = [];
    for (let index = 0; index < 32; index += 1) answers.push(await call('panels.emit', { topic: 't', data: index }));
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(30);
    expect(answers.at(-1)).toMatchObject({ status: 429 });
    expect(emitToFrames).toHaveBeenCalledTimes(30);
    at = 1_000;
    expect(await call('panels.emit', { topic: 't' })).toMatchObject({ status: 200 });
  });

  test('a panel event over the size is refused', async () => {
    const { call, emitToFrames } = harness();
    expect(await call('panels.emit', { topic: 't', data: 'x'.repeat(70_000) })).toMatchObject({ status: 413 });
    expect(emitToFrames).not.toHaveBeenCalled();
  });

  test('bounds the characters a service sends its panels each second', async () => {
    const { call, emitToFrames } = harness();
    const answers = [];
    for (let index = 0; index < 5; index += 1) answers.push(await call('panels.emit', { topic: 't', data: 'x'.repeat(60_000) }));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 429]);
    expect(emitToFrames).toHaveBeenCalledTimes(4);
  });

  test('instructions need their own grant', async () => {
    const guest = row({ instructions: undefined, capabilityGrants: ['service', 'transcript', 'sessionControl'] });
    const { call, instructions } = harness(guest);
    expect(await call('instructions.set', { directory: null, text: 'x' })).toMatchObject({ status: 403 });
    expect(instructions.set).not.toHaveBeenCalled();
  });

  test('settings reach the service, and the card note reaches the card', async () => {
    const { call, setConfigurationNote } = harness();
    expect(await call('settings.read', {})).toEqual({ status: 200, body: { result: { settings: { key: 'secret' } } } });
    await call('status.set', { needsConfiguration: 'Connect a workspace' });
    expect(setConfigurationNote).toHaveBeenCalledWith('desk', 'Connect a workspace');
  });

  test('the language reaches a service that asked for nothing beyond running', async () => {
    const plain = row({ sessionControl: undefined, instructions: undefined, capabilityGrants: ['service'] });
    const { call } = harness(plain, { readLocale: async () => 'es' });
    expect(await call('locale.read', {})).toEqual({ status: 200, body: { result: { locale: 'es' } } });
  });
});

describe('acting for the user', () => {
  const answering = (overrides = {}) => row({
    sessionControl: { content: true, answers: true },
    capabilityGrants: ['service', 'transcript', 'sessionControl', 'sessionAnswers', 'instructions'],
    ...overrides,
  });

  test('a stop needs session control only', async () => {
    const { call, control } = harness();
    expect(await call('sessions.stop', { sessionId: 'ses_1' })).toEqual({ status: 200, body: { result: { stopped: true } } });
    expect(control.stopSession).toHaveBeenCalledWith('ses_1');
  });

  test('a message dismisses the open form before it goes, so it does not wait behind it', async () => {
    const { call, control } = harness();
    await call('sessions.send', { sessionId: 'ses_1', prompt: 'use the second one' });
    expect(control.dismissOpenForms).toHaveBeenCalledWith('ses_1');
    expect(control.dismissOpenForms.mock.invocationCallOrder[0]).toBeLessThan(control.execute.mock.invocationCallOrder[0]);
  });

  test('answers are refused without sessionControl.answers, whatever the grant says', async () => {
    const { call, control } = harness(row({ capabilityGrants: ['service', 'transcript', 'sessionControl', 'sessionAnswers', 'instructions'] }));
    expect(await call('sessions.answerPermission', { sessionId: 'ses_1', requestId: 'per_1', decision: 'allow' }))
      .toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(await call('sessions.answerForm', { sessionId: 'ses_1', formId: 'frm_1', values: { pick: 'a' } }))
      .toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(control.answerPermission).not.toHaveBeenCalled();
    expect(control.answerForm).not.toHaveBeenCalled();
  });

  test('an allow lets the agent do it once, and only a refusal carries a note', async () => {
    const { call, control } = harness(answering());
    await call('sessions.answerPermission', { sessionId: 'ses_1', requestId: 'per_1', decision: 'allow', message: 'ignored' });
    expect(control.answerPermission).toHaveBeenLastCalledWith({ sessionID: 'ses_1', requestID: 'per_1', decision: 'once', message: undefined });
    await call('sessions.answerPermission', { sessionId: 'ses_1', requestId: 'per_2', decision: 'deny', message: 'Not on main' });
    expect(control.answerPermission).toHaveBeenLastCalledWith({ sessionID: 'ses_1', requestID: 'per_2', decision: 'reject', message: 'Not on main' });
    expect(await call('sessions.answerPermission', { sessionId: 'ses_1', requestId: 'per_3', decision: 'always' })).toMatchObject({ status: 400 });
  });

  test('a form takes values or is dismissed with null', async () => {
    const { call, control } = harness(answering());
    expect(await call('sessions.answerForm', { sessionId: 'ses_1', formId: 'frm_1', values: { pick: 'a', tags: ['x'] } }))
      .toEqual({ status: 200, body: { result: { answered: true } } });
    expect(control.answerForm).toHaveBeenLastCalledWith({ sessionID: 'ses_1', formID: 'frm_1', answer: { pick: 'a', tags: ['x'] }, message: undefined });
    await call('sessions.answerForm', { sessionId: 'ses_1', formId: 'frm_2', values: null, message: 'Answered in Telegram' });
    expect(control.answerForm).toHaveBeenLastCalledWith({ sessionID: 'ses_1', formID: 'frm_2', answer: null, message: 'Answered in Telegram' });
  });

  test('an answer to a request that already settled says so', async () => {
    const { call, control } = harness(answering());
    control.answerPermission.mockRejectedValueOnce(new OpenChamberControlError('This request is no longer waiting for an answer', 404));
    expect(await call('sessions.answerPermission', { sessionId: 'ses_1', requestId: 'per_1', decision: 'allow' }))
      .toMatchObject({ status: 404, body: { error: { message: 'This request is no longer waiting for an answer' } } });
  });
});

describe('reading replies', () => {
  test('the transcript grant from session events does not open replies', async () => {
    const guest = row({ sessionControl: {}, sessionEvents: { events: ['turn-finished'], content: true } });
    const { call, control } = harness(guest);
    expect(await call('sessions.lastReply', { sessionId: 'ses_1' })).toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(control.execute).not.toHaveBeenCalled();
  });
});

describe('sidebar marks', () => {
  const marking = (overrides = {}) => row({
    sessionControl: undefined,
    instructions: undefined,
    marks: true,
    capabilityGrants: ['service', 'marks'],
    ...overrides,
  });
  const failed = { icon: 'close-circle', tone: 'error', text: '2 tests failed' };
  const target = { sessionId: 'ses_1' };

  test('a service with the approval sets, replaces and removes a mark', async () => {
    const { call, marks } = harness(marking());
    expect(await call('marks.set', { target, mark: failed })).toEqual({ status: 200, body: { result: { saved: true } } });
    expect(await call('marks.set', { target: { directory: '/repo', branch: 'main' }, mark: { ...failed, url: 'https://ci.example/7' } })).toMatchObject({ status: 200 });
    expect(marks.list('desk')).toEqual([
      { target, mark: failed },
      { target: { directory: '/repo', branch: 'main' }, mark: { ...failed, url: 'https://ci.example/7' } },
    ]);
    expect(await call('marks.set', { target, mark: null })).toMatchObject({ status: 200 });
    expect(marks.list('desk')).toHaveLength(1);
  });

  test('needs its own approval, and a manifest that still asks for it', async () => {
    const withoutGrant = harness(marking({ marks: undefined, capabilityGrants: ['service'] }));
    expect(await withoutGrant.call('marks.set', { target, mark: failed })).toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(withoutGrant.marks.list('desk')).toEqual([]);
    // The grant of a version that asked for marks, under a manifest that no longer does.
    const leftover = harness(marking({ marks: undefined }));
    expect(await leftover.call('marks.set', { target, mark: failed })).toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(leftover.marks.list('desk')).toEqual([]);
  });

  test('a paused or unapproved extension sets none, whatever its process still holds', async () => {
    for (const guest of [marking({ enabled: false }), marking({ capabilityGrants: [] }), marking({ capabilityGrants: ['marks'] })]) {
      const { call, marks } = harness(guest);
      expect(await call('marks.set', { target, mark: failed })).toMatchObject({ status: 403, body: { error: { code: 'DISABLED' } } });
      expect(marks.list('desk')).toEqual([]);
    }
  });

  test('enterprise mode refuses the service, and its marks with it', async () => {
    const guest = marking();
    const blocked = enterpriseBlockedCapabilities(guest, { source: 'zip' }, { enterpriseMode: true, allowedExtensions: [] });
    expect(blocked).toEqual(['service']);
    // As the catalog lists it then: the refused capability is no longer granted.
    const listed = { ...guest, enterpriseBlocked: blocked, capabilityGrants: guest.capabilityGrants.filter((capability) => !blocked.includes(capability)) };
    const { call, marks } = harness(listed);
    expect(await call('marks.set', { target, mark: failed })).toMatchObject({ status: 403, body: { error: { code: 'DISABLED' } } });
    expect(marks.list('desk')).toEqual([]);
  });

  test('a mark that does not parse is refused before anything is read', async () => {
    const listGuests = vi.fn(async () => [marking()]);
    const { call, marks } = harness(marking(), { listGuests });
    for (const input of [
      { target, mark: { ...failed, tone: 'red' } },
      { target, mark: { ...failed, url: 'http://ci.example/7' } },
      { target, mark: { ...failed, html: '<b>x</b>' } },
      { target: { branch: 'main' }, mark: failed },
      { target },
    ]) {
      expect((await call('marks.set', input)).status).toBe(400);
    }
    expect(listGuests).not.toHaveBeenCalled();
    expect(marks.list('desk')).toEqual([]);
  });

  test('bounds how often marks change, and a mark set to what it is costs nothing', async () => {
    const { call, marks } = harness(marking());
    for (let index = 0; index < SERVICE_MARK_RATE_MAX; index += 1) {
      expect((await call('marks.set', { target, mark: { ...failed, text: `run ${index}` } })).status).toBe(200);
      expect((await call('marks.set', { target, mark: { ...failed, text: `run ${index}` } })).status).toBe(200);
    }
    expect(await call('marks.set', { target, mark: { ...failed, text: 'one more' } })).toMatchObject({ status: 429, body: { error: { code: 'TOO_MANY_EVENTS' } } });
    expect(marks.list('desk')).toEqual([{ target, mark: { ...failed, text: `run ${SERVICE_MARK_RATE_MAX - 1}` } }]);
    // Still what it already is: answered as saved.
    expect((await call('marks.set', { target, mark: { ...failed, text: `run ${SERVICE_MARK_RATE_MAX - 1}` } })).status).toBe(200);
  });

  test('the budget comes back as the minute passes', async () => {
    let at = 0;
    const { call } = harness(marking(), { now: () => at });
    for (let index = 0; index < SERVICE_MARK_RATE_MAX; index += 1) await call('marks.set', { target, mark: { ...failed, text: `run ${index}` } });
    expect((await call('marks.set', { target, mark: failed })).status).toBe(429);
    at = 60_000;
    expect((await call('marks.set', { target, mark: failed })).status).toBe(200);
  });

  test('a service that holds every mark it may is told to remove one', async () => {
    let at = 0;
    const { call, marks } = harness(marking(), { now: () => at });
    for (let index = 0; index < SERVICE_MARKS_MAX; index += 1) {
      at += 60_000;
      expect((await call('marks.set', { target: { sessionId: `ses_${index}` }, mark: failed })).status).toBe(200);
    }
    expect(await call('marks.set', { target: { sessionId: 'one-more' }, mark: failed })).toMatchObject({ status: 409, body: { error: { code: 'TOO_MANY_MARKS' } } });
    expect(marks.list('desk')).toHaveLength(SERVICE_MARKS_MAX);
  });

  test('a call that finishes reading the catalog after its process stopped writes nothing', async () => {
    let running = true;
    const guestIdOfToken = (token) => (running && token === 'live-token' ? 'desk' : null);
    const marks = createGuestMarks({ guestIdOfToken });
    let release;
    const reading = new Promise((resolve) => {
      release = resolve;
    });
    const { call } = harness(marking(), {
      guestIdOfToken,
      marks,
      listGuests: async () => {
        await reading;
        return [marking()];
      },
    });
    const pending = call('marks.set', { target, mark: failed });
    running = false;
    release();
    expect(await pending).toMatchObject({ status: 401, body: { error: { code: 'HANDLE_UNKNOWN' } } });
    running = true;
    expect(marks.list('desk')).toEqual([]);
  });
});

describe('service notifications.send', () => {
  const notifying = (overrides = {}) => row({
    sessionControl: undefined,
    instructions: undefined,
    capabilities: ['notify'],
    capabilityGrants: ['service', 'notify'],
    notifyEnabled: true,
    ...overrides,
  });

  test('requires the notify grant and delegates with a live bearer recheck', async () => {
    const send = vi.fn(async (_guestId, _input, options) => {
      if (!(await options?.verifyActive?.())) return { ok: false, status: 401, code: 'HANDLE_UNKNOWN', message: 'This service is no longer running.' };
      return { ok: true, result: { delivered: true } };
    });
    const withoutGrant = harness(notifying({ capabilities: [], capabilityGrants: ['service'] }), { notify: { send } });
    expect(await withoutGrant.call('notifications.send', { title: 'Reset soon' }))
      .toMatchObject({ status: 403, body: { error: { code: 'NOT_GRANTED' } } });
    expect(send).not.toHaveBeenCalled();

    let alive = true;
    const withGrant = harness(notifying(), {
      notify: { send },
      guestIdOfToken: (token) => (alive && token === 'live-token' ? 'desk' : null),
    });
    expect(await withGrant.call('notifications.send', { title: 'Reset in 24h', body: '12% left', tag: 'codex-reset' }))
      .toEqual({ status: 200, body: { result: { delivered: true } } });

    send.mockImplementationOnce(async (_guestId, _input, options) => {
      alive = false;
      if (!(await options?.verifyActive?.())) return { ok: false, status: 401, code: 'HANDLE_UNKNOWN', message: 'This service is no longer running.' };
      return { ok: true, result: { delivered: true } };
    });
    expect(await withGrant.call('notifications.send', { title: 'Late notice' }))
      .toMatchObject({ status: 401, body: { error: { code: 'HANDLE_UNKNOWN' } } });
  });
});
