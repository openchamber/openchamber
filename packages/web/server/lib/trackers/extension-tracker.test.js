import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GUEST_TRACKER_TIMEOUT_MS, TRACKER_PROVIDER_LIST_MAX, TRACKER_PROVIDER_RESPONSE_MAX, trackerProviderTimeoutMs } from '@openchamber/sdk';

import { createOutboundHandles } from '../source-control/outbound-handles.js';
import { createTrackerAccounts, trackerAccountKey, trackerAccountsPersistPath } from './extension-accounts.js';
import { buildExtensionTrackerDescriptor } from './extension-descriptor.js';
import { createTrackerOAuth } from './extension-oauth.js';
import { TRACKER_READ_BACKSTOP_MS, createExtensionTracker, isTrackerGuest, normalizeTrackerInstance } from './extension-tracker.js';
import { createTrackerRegistry } from './registry.js';
import { registerTrackerRoutes } from './routes.js';

const contribution = {
  wire: 1,
  label: 'YouTrack',
  instances: { kind: 'user', label: 'Server address', placeholder: 'https://youtrack.example.com' },
  auth: {
    token: { header: 'authorization', scheme: 'bearer' },
    oauth: { authorizeUrl: '/hub/api/rest/oauth2/auth', tokenUrl: '/hub/api/rest/oauth2/token', scopes: ['YouTrack'] },
  },
  capabilities: { multipleAccounts: true, stateUpdate: true, children: true, labels: true, priority: true, fields: true, filters: { people: true, priority: true }, projectMapping: true, sessionComments: true },
  stateFilters: ['open', 'all', 'todo', 'in-progress', 'done'],
  identifier: 'key-number',
  urls: { item: ['/issue/{id}'] },
};

const trackerGuest = (overrides = {}) => ({
  id: 'youtrack', name: 'YouTrack Bridge', packageRoot: '/pkg/youtrack', enabled: true,
  service: { entry: 'service/main.js', runtime: 'host', provides: ['tracker'] },
  tracker: contribution,
  capabilityGrants: ['service'],
  ...overrides,
});

const INSTANCE = 'https://yt.example.com';
const accountKey = (providerId, instance = INSTANCE) => trackerAccountKey(instance, providerId);
const summary = (identifier = 'PROJ-1') => ({
  id: `id-${identifier}`, identifier, title: `Item ${identifier}`, url: `${INSTANCE}/issue/${identifier}`,
  state: { id: 's-1', name: 'Open', category: 'todo' }, priority: 'high', labels: [], assignee: null, container: { id: 'p-1', key: 'PROJ', name: 'Project' },
  fields: [{ id: 'f-1', label: 'Story points', value: '5' }],
});

const dirs = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

/** An adapter over a real account store and real handles, with a scripted service and a scripted server behind the handles. */
const harness = async ({ guest = trackerGuest(), server = async () => new Response('{}', { status: 200 }), instance = null, instances, wrapAccounts = (value) => value, healthChanged } = {}) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-tracker-'));
  dirs.push(dir);
  let clock = Date.now();
  const accounts = createTrackerAccounts({ persistPath: trackerAccountsPersistPath(dir), now: () => (clock += 1) });
  const handles = createOutboundHandles({ fetch: server, now: () => clock });
  const oauth = createTrackerOAuth({ now: () => clock });
  const calls = [];
  const warnings = [];
  let catalog = guest;
  const answers = {
    'auth.probe': () => ({ ok: true, data: { supported: true } }),
    'auth.verify': () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona', name: 'Mona' } } }),
    'items.list': () => ({ ok: true, data: { items: [summary()], cursor: null, hasMore: false } }),
    'items.get': () => ({ ok: true, data: { item: { ...summary(), description: 'Steps', comments: [], children: [summary('PROJ-2')], childrenMore: false, parent: summary('PROJ-0') } } }),
    'items.updateState': (request) => ({ ok: true, data: { item: { ...summary(), state: { id: request.input.stateId, name: 'Done', category: 'done' } } } }),
    'items.liveSummaries': (request) => ({ ok: true, data: { items: request.input.identifiers.map((identifier) => ({ identifier, title: `Item ${identifier}`, state: { name: 'Open', category: 'todo' } })) } }),
    'states.list': () => ({ ok: true, data: { states: [{ id: 's-1', name: 'Open', category: 'todo', position: 0 }] } }),
    'containers.list': () => ({ ok: true, data: { containers: [{ id: 'p-1', key: 'PROJ', name: 'Project' }, { id: 'p-2', key: 'OPS', name: 'Ops' }] } }),
    'filters.list': () => ({ ok: true, data: { filters: [{ id: 'f-1', name: 'My queue' }, { id: 'f-2', name: 'Reported by me' }] } }),
    'comments.create': () => ({ ok: true, data: { comment: { id: 'c-1' } } }),
  };
  let proxyFailure = null;
  /** The scripted service: records the call, optionally sends outbound through the handle, and answers. */
  const proxy = async (params) => {
    const request = JSON.parse(params.body);
    calls.push({ params, request });
    if (proxyFailure) throw proxyFailure;
    const answer = await answers[request.method](request, params);
    const body = typeof answer === 'string' ? answer : JSON.stringify(answer);
    // The real proxy stops reading past the call's limit on the UTF-8 body.
    if (Buffer.byteLength(body) > params.responseMax) {
      throw Object.assign(new Error(`The service answered with more than ${params.responseMax} bytes.`), { code: 'RESPONSE_TOO_LARGE' });
    }
    return { status: 200, body };
  };
  const reconcile = vi.fn(async () => {});
  const descriptorInput = { guestId: guest.id, contribution: guest.tracker, instance };
  const descriptor = buildExtensionTrackerDescriptor(instances ? { ...descriptorInput, instances } : descriptorInput);
  const createId = (() => { let n = 0; return () => `req-${n += 1}`; })();
  /** An adapter over the shared store and OAuth state, as extension-trackers.js builds again when the extension updates. */
  const build = () => createExtensionTracker({
    descriptor, guest, contribution: guest.tracker,
    currentGuest: async () => catalog,
    reconcile, accounts: wrapAccounts(accounts), handles, oauth,
    persistPath: '/data/extensions.json',
    proxy,
    healthChanged,
    now: () => clock,
    createId,
    warn: (...args) => warnings.push(args.join(' ')),
  });
  const tracker = build();
  return {
    tracker, build, accounts, handles, oauth, calls, warnings, answers, reconcile, descriptor,
    setCatalog: (next) => { catalog = next; },
    failProxyWith: (error) => { proxyFailure = error; },
    tick: (ms) => { clock += ms; },
    /** The service's own outbound request through the call's handle, as the callback listener serves it. */
    outbound: (request, body) => handles.serve({ bearer: request.session.handle, body }),
  };
};

const connect = (h, extra = {}) => h.tracker.auth.connectToken({ instance: INSTANCE, token: 'secret-1', ...extra });

describe('isTrackerGuest and the typed instance', () => {
  it('retains the failure when a stored token loses its auth declaration', async () => {
    const h = await harness({
      guest: trackerGuest({ tracker: { ...contribution, auth: { oauth: contribution.auth.oauth } } }),
    });
    await h.accounts.connect('ext-youtrack', {
      instance: INSTANCE,
      account: { providerId: 'u-1', login: 'mona' },
      credential: { kind: 'token', token: 'secret-1', login: null },
    });
    await expect(h.tracker.list()).rejects.toThrow("Cannot read properties of null (reading 'header')");
  });

  it('forwards a nullable account instance without inventing an origin', async () => {
    const h = await harness({
      wrapAccounts: (accounts) => ({
        ...accounts,
        read: async (id) => {
          const stored = await accounts.read(id);
          return stored ? { ...stored, accounts: stored.accounts.map((account) => ({ ...account, instance: null })) } : null;
        },
      }),
    });
    await connect(h);
    expect(await h.tracker.list()).toMatchObject({ connected: true });
    expect(h.calls.at(-1).request.session.instance).toBeNull();
  });

  it('needs an enabled, fully approved package with the role and its contribution', () => {
    expect(isTrackerGuest(trackerGuest())).toBe(true);
    expect(isTrackerGuest(trackerGuest({ enabled: false }))).toBe(false);
    expect(isTrackerGuest(trackerGuest({ capabilityGrants: [] }))).toBe(false);
    expect(isTrackerGuest(trackerGuest({ tracker: undefined }))).toBe(false);
    expect(isTrackerGuest(trackerGuest({ service: { entry: 'service/main.js', runtime: 'host', provides: ['notifications'] } }))).toBe(false);
    expect(isTrackerGuest(trackerGuest({ id: 'a'.repeat(29) }))).toBe(false);
  });

  it('a typed instance is an https origin, or http on this machine', () => {
    expect(normalizeTrackerInstance(' https://yt.example.com/ ')).toBe('https://yt.example.com');
    expect(normalizeTrackerInstance('http://127.0.0.1:4568')).toBe('http://127.0.0.1:4568');
    for (const value of ['http://yt.example.com', 'https://yt.example.com/issues', 'https://u:p@yt.example.com', 'https://yt.example.com/?x=1', 'ftp://yt.example.com', 'nope', 42]) {
      expect(normalizeTrackerInstance(value)).toBeNull();
    }
  });
});

describe('connecting an extension tracker with a token', () => {
  it('probes the instance, verifies through the service with a handle that carries the token, stores the account and reports it', async () => {
    const h = await harness();
    const view = await connect(h);
    expect(view).toMatchObject({ instance: INSTANCE, activeAccountId: accountKey('u-1'), accounts: [{ id: accountKey('u-1'), login: 'mona', name: 'Mona', status: 'valid', method: 'token' }] });
    expect(h.calls.map((call) => call.request.method)).toEqual(['auth.probe', 'auth.verify']);
    expect(h.calls[0].request).toMatchObject({ v: 1, provider: 'ext-youtrack', session: { instance: INSTANCE, account: null } });
    expect(h.calls[0].params).toMatchObject({ guestId: 'youtrack', path: '/tracker', method: 'POST', granted: ['service'] });
    // The handle, never the token, travels to the service.
    expect(JSON.stringify(h.calls)).not.toContain('secret-1');
    expect(h.reconcile).toHaveBeenCalled();

    const status = await h.tracker.auth.status({ origin: 'https://app.example.com' });
    expect(status).toMatchObject({
      connected: true,
      account: { id: accountKey('u-1'), name: 'Mona', instance: INSTANCE, current: true, status: 'valid', method: 'token' },
      connect: { instance: INSTANCE, instances: { kind: 'user', label: 'Server address' }, hasClient: false, redirectUri: 'https://app.example.com/api/tracker/ext-youtrack/oauth/callback' },
    });
    expect(JSON.stringify(status)).not.toContain('secret-1');
  });

  it('refuses what cannot be connected before anything is sent, and a server the extension cannot work with', async () => {
    const h = await harness();
    await expect(connect(h, { token: '  ' })).rejects.toMatchObject({ status: 400, code: 'TOKEN_REQUIRED' });
    await expect(h.tracker.auth.connectToken({ instance: 'http://yt.example.com', token: 't' })).rejects.toMatchObject({ status: 400, code: 'INSTANCE_INVALID' });
    expect(h.calls).toHaveLength(0);
    h.answers['auth.probe'] = () => ({ ok: true, data: { supported: false, message: 'Not a YouTrack server' } });
    await expect(connect(h)).rejects.toMatchObject({ status: 400, code: 'UNSUPPORTED_INSTANCE', message: 'Not a YouTrack server' });
    h.answers['auth.probe'] = () => ({ ok: true, data: { supported: true } });
    h.answers['auth.verify'] = () => ({ ok: false, error: { message: 'bad token', status: 401 } });
    // A 401 the server did not give is a malformed answer, and a refused token is said so once the server gave it.
    await expect(connect(h)).rejects.toMatchObject({ status: 502, code: 'MALFORMED_PROVIDER_RESPONSE' });
    const refusing = await harness({ server: async () => new Response('', { status: 401 }) });
    refusing.answers['auth.verify'] = async (request) => {
      await refusing.outbound(request, { method: 'GET', path: '/api/users/me' });
      return { ok: false, error: { message: 'bad token', status: 401 } };
    };
    await expect(connect(refusing)).rejects.toMatchObject({ status: 401, code: 'TOKEN_REFUSED' });
    expect((await refusing.tracker.auth.status()).connected).toBe(false);
  });

  it('a basic-auth tracker stores the typed username as the login and refuses one the handle cannot send', async () => {
    const basic = { ...contribution, auth: { token: { header: 'authorization', scheme: 'basic', username: true } } };
    const h = await harness({ guest: trackerGuest({ tracker: basic }) });
    await expect(connect(h)).rejects.toMatchObject({ code: 'USERNAME_REQUIRED' });
    await expect(connect(h, { username: 'mo:na' })).rejects.toMatchObject({ code: 'USERNAME_INVALID' });
    const view = await connect(h, { username: 'mona@corp' });
    expect(view.accounts[0].login).toBe('mona@corp');
  });

  it('a disconnect while the verification is pending wins, and the next connect lands', async () => {
    const h = await harness();
    let release;
    h.answers['auth.verify'] = () => new Promise((resolve) => { release = resolve; });
    const pending = connect(h);
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(await h.tracker.auth.disconnect()).toEqual({ removed: false });
    release({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await expect(pending).rejects.toMatchObject({ status: 409, code: 'CONNECT_SUPERSEDED' });
    expect((await h.tracker.auth.status()).connected).toBe(false);
  });

  it('the first-started connect that finishes last is refused: the newer account stands', async () => {
    const h = await harness();
    let releaseFirst;
    let verifies = 0;
    h.answers['auth.verify'] = async () => {
      verifies += 1;
      if (verifies === 1) {
        await new Promise((resolve) => { releaseFirst = resolve; });
        return { ok: true, data: { account: { id: 'u-1', login: 'mona' } } };
      }
      return { ok: true, data: { account: { id: 'u-2', login: 'bob' } } };
    };
    const first = connect(h, { token: 'secret-1' });
    await vi.waitFor(() => expect(releaseFirst).toBeDefined());
    const second = await connect(h, { token: 'secret-2' });
    expect(second.activeAccountId).toBe(accountKey('u-2'));
    releaseFirst();
    await expect(first).rejects.toMatchObject({ status: 409, code: 'CONNECT_SUPERSEDED' });
    const status = await h.tracker.auth.status();
    expect(status.accounts.map((account) => account.id)).toEqual([accountKey('u-2')]);
    expect(JSON.stringify(await h.accounts.read('ext-youtrack'))).not.toContain('secret-1');
  });

  it('a full tracker refuses the thirty-third account before the service, or the browser, is asked anything', async () => {
    const h = await harness();
    for (let index = 1; index <= 32; index += 1) {
      h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: `u-${index}`, login: `user${index}` } } });
      await connect(h, { token: `secret-${index}` });
    }
    const sent = h.calls.length;
    await expect(connect(h, { token: 'secret-33' })).rejects.toMatchObject({ status: 409, code: 'ACCOUNTS_FULL' });
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' })).rejects.toMatchObject({ status: 409, code: 'ACCOUNTS_FULL' });
    expect(h.calls).toHaveLength(sent);
    expect((await h.tracker.auth.status()).accounts).toHaveLength(32);
  });

  it('a second account can live on another server; every read carries its account\'s site and activate switches back', async () => {
    const other = 'https://other.example.com';
    const h = await harness();
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-2', login: 'bob', name: 'Bob' } } });
    const view = await connect(h, { instance: other, token: 'secret-2' });
    expect(view.accounts.map((account) => `${account.id}@${account.instance}`)).toEqual([`${accountKey('u-1')}@${INSTANCE}`, `${accountKey('u-2', other)}@${other}`]);
    expect(view.activeAccountId).toBe(accountKey('u-2', other));
    expect(view.instance).toBe(other);

    // The active account decides the server: the credential and its site travel together.
    await h.tracker.list();
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: other, account: { id: 'u-2', login: 'bob' } });
    expect(h.calls.at(-1).request.session.handle).toBeTruthy();

    const switched = await h.tracker.auth.activate(accountKey('u-1'));
    expect(switched).toMatchObject({ connected: true, account: { id: accountKey('u-1'), instance: INSTANCE }, connect: { instance: INSTANCE } });
    await h.tracker.list();
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: INSTANCE, account: { id: 'u-1' } });
    expect(await h.tracker.auth.activate('nope')).toBeNull();

    // Disconnecting the active account leaves the other account on its own server.
    expect(await h.tracker.auth.disconnect()).toEqual({ removed: true });
    const remaining = await h.tracker.auth.status();
    expect(remaining.account).toMatchObject({ id: accountKey('u-2', other), instance: other });
    expect(remaining.connect.instance).toBe(other);
    await h.tracker.list();
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: other, account: { id: 'u-2' } });

    // Nothing typed: a connect uses the active account's server.
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-3', login: 'cara' } } });
    const joined = await h.tracker.auth.connectToken({ token: 'x' });
    expect(joined).toMatchObject({ instance: other, activeAccountId: accountKey('u-3', other) });
  });

  it('with one account per tracker, another server is refused while accounts live here', async () => {
    const single = { ...contribution, capabilities: { ...contribution.capabilities, multipleAccounts: false } };
    const h = await harness({ guest: trackerGuest({ tracker: single }) });
    await connect(h);
    await expect(h.tracker.auth.connectToken({ instance: 'https://other.example.com', token: 'x' })).rejects.toMatchObject({ status: 409, code: 'INSTANCE_MISMATCH' });
    await expect(h.tracker.auth.setOAuthClient({ instance: 'https://other.example.com', clientId: 'c' })).rejects.toMatchObject({ code: 'INSTANCE_MISMATCH' });
    // Without a typed address the account's server stands.
    expect(await h.tracker.auth.connectToken({ token: 'x' })).toMatchObject({ instance: INSTANCE });
  });
});

describe('reading and writing through an extension tracker', () => {
  it('answers disconnected without an account and nothing is sent', async () => {
    const h = await harness();
    expect(await h.tracker.list({ state: 'open' })).toEqual({ connected: false });
    expect(await h.tracker.get('id-PROJ-1')).toEqual({ connected: false });
    expect(await h.tracker.liveSummaries(['PROJ-1'])).toEqual({ connected: false });
    expect(await h.tracker.mapping.get()).toEqual({ connected: false });
    expect(await h.tracker.mapping.set({ defaultProjectPath: '/repo', containerProjectPaths: {} })).toEqual({ connected: false });
    expect(await h.tracker.filters()).toEqual({ connected: false });
    expect(h.calls).toHaveLength(0);
  });

  it('routes a URL lookup and a detail read to the account of that site, and refuses a site whose account is unusable', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ instances: [INSTANCE, other] });
    await connect(h);
    // The same provider account id signs in on both servers.
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await connect(h, { instance: other });
    h.answers['items.get'] = (request) => ({
      ok: true,
      data: { item: { ...summary(request.input.id), url: `${request.session.instance}/issue/${request.input.id}` } },
    });
    // The same issue key lives on both servers: the B link answers B's item, never A's.
    const fromB = await h.tracker.list({ query: `${other}/issue/PROJ-7` });
    expect(fromB).toMatchObject({ items: [{ identifier: 'PROJ-7', url: `${other}/issue/PROJ-7` }] });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.get', input: { id: 'PROJ-7' }, session: { instance: other, account: { id: 'u-1' } } });
    const fromA = await h.tracker.get(`${INSTANCE}/issue/PROJ-7`);
    expect(fromA).toMatchObject({ item: { identifier: 'PROJ-7', url: `${INSTANCE}/issue/PROJ-7` } });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.get', input: { id: 'PROJ-7' }, session: { instance: INSTANCE, account: { id: 'u-1' } } });

    // B is written off; A stays connected. The B link is refused, never answered with A's issue.
    const stored = await h.accounts.read('ext-youtrack');
    const onB = stored.accounts.find((account) => account.key === accountKey('u-1', other));
    await h.accounts.markInvalid('ext-youtrack', onB.key, 'unauthorized', onB.revision);
    const sent = h.calls.length;
    await expect(h.tracker.list({ query: `${other}/issue/PROJ-7` })).rejects.toMatchObject({ status: 409, code: 'INSTANCE_NOT_CONNECTED' });
    await expect(h.tracker.get(`${other}/issue/PROJ-7`)).rejects.toMatchObject({ status: 409, code: 'INSTANCE_NOT_CONNECTED' });
    expect(h.calls).toHaveLength(sent);
  });

  it('labels a pending read with the site that served it when the active account switches meanwhile', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ instances: [INSTANCE, other] });
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await connect(h, { instance: other });
    await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
    const gates = [];
    const held = (answer) => async (request) => {
      await new Promise((resolve) => { gates.push(resolve); });
      return answer(request);
    };
    const switchToBWhileHeld = async (pending) => {
      await vi.waitFor(() => expect(gates).toHaveLength(1));
      await h.tracker.auth.activate(accountKey('u-1', other));
      gates.splice(0)[0]();
      const answer = await pending;
      await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
      return answer;
    };

    h.answers['items.list'] = held(() => ({ ok: true, data: { items: [summary('PROJ-7')], cursor: null, hasMore: false } }));
    expect(await switchToBWhileHeld(h.tracker.list())).toMatchObject({ items: [{ identifier: 'PROJ-7', instance: INSTANCE }] });
    h.answers['items.get'] = held(() => ({ ok: true, data: { item: summary('PROJ-7') } }));
    expect(await switchToBWhileHeld(h.tracker.get('PROJ-7'))).toMatchObject({ item: { identifier: 'PROJ-7', instance: INSTANCE } });
    h.answers['items.updateState'] = held((request) => ({ ok: true, data: { item: { ...summary('PROJ-7'), state: { id: request.input.stateId, name: 'Done', category: 'done' } } } }));
    expect(await switchToBWhileHeld(h.tracker.updateState({ id: 'PROJ-7', stateId: 's-2' }))).toMatchObject({ item: { instance: INSTANCE } });

    // Every chunk of a long live-summaries read stays on the site of the first.
    const identifiers = Array.from({ length: 60 }, (_, index) => `PROJ-${index + 1}`);
    let first = true;
    h.answers['items.liveSummaries'] = async (request) => {
      if (first) {
        first = false;
        await new Promise((resolve) => { gates.push(resolve); });
      }
      return { ok: true, data: { items: request.input.identifiers.map((identifier) => ({ identifier, title: identifier, state: { name: 'Open', category: 'todo' } })) } };
    };
    const summaries = await switchToBWhileHeld(h.tracker.liveSummaries(identifiers));
    expect(summaries.items).toHaveLength(60);
    const chunks = h.calls.filter((call) => call.request.method === 'items.liveSummaries');
    expect(chunks.map((call) => call.request.session.instance)).toEqual([INSTANCE, INSTANCE]);
  });

  it('forwards reads as the current account and sets the provider on every item, parent and child', async () => {
    const h = await harness();
    await connect(h);
    const list = await h.tracker.list({ query: 'login', state: 'todo', people: 'me', priority: 'all', containerId: null, savedFilter: 'f-1' });
    expect(list).toMatchObject({ connected: true, hasMore: false, cursor: null, items: [{ provider: 'ext-youtrack', identifier: 'PROJ-1', fields: [{ id: 'f-1', label: 'Story points', value: '5' }] }] });
    const listCall = h.calls.at(-1).request;
    expect(listCall).toMatchObject({ method: 'items.list', session: { instance: INSTANCE, account: { id: 'u-1', login: 'mona' } }, input: { query: 'login', state: 'todo', people: 'me', priority: 'all', containerId: null, savedFilter: 'f-1' } });
    expect(h.calls.at(-1).params.granted).toEqual(['service']);
    const got = await h.tracker.get('id-PROJ-1');
    expect(got.item).toMatchObject({ provider: 'ext-youtrack', parent: { provider: 'ext-youtrack', identifier: 'PROJ-0' }, children: [{ provider: 'ext-youtrack', identifier: 'PROJ-2' }] });
    expect(await h.tracker.states('p-1')).toEqual({ connected: true, states: [{ id: 's-1', name: 'Open', category: 'todo', position: 0 }] });
    const updated = await h.tracker.updateState({ id: 'id-PROJ-1', stateId: 's-9' });
    expect(updated.item).toMatchObject({ provider: 'ext-youtrack', state: { id: 's-9', category: 'done' } });
    // Defaults the shell leaves out are filled in before the service sees them, and an unscoped
    // list keeps the payload every provider knew before saved filters existed.
    await h.tracker.list();
    expect(h.calls.at(-1).request.input).toEqual({ state: 'open', people: 'any', priority: 'all', containerId: null });
    // The id is opaque: surrounding whitespace is part of it.
    await h.tracker.list({ savedFilter: '  f-1  ' });
    expect(h.calls.at(-1).request.input).toMatchObject({ savedFilter: '  f-1  ' });
    expect(await h.tracker.filters()).toEqual({ connected: true, filters: [{ id: 'f-1', name: 'My queue' }, { id: 'f-2', name: 'Reported by me' }] });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'filters.list', input: {}, session: { instance: INSTANCE, account: { id: 'u-1', login: 'mona' } } });
  });

  it('a pasted link keeps the account a search is bound to on that site, and still reaches another site', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ instances: [INSTANCE, other] });
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-2', login: 'bob' } } });
    await connect(h, { token: 'secret-2' });
    await connect(h, { instance: other, token: 'secret-3' });
    await h.tracker.auth.activate(accountKey('u-2'));
    // Another client switched this site to u-2: a search bound to u-1 reads nothing as u-2.
    const sent = h.calls.length;
    await expect(h.tracker.list({ query: `${INSTANCE}/issue/PROJ-7`, account: accountKey('u-1') })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    expect(h.calls).toHaveLength(sent);
    // A link to another site is an intentional lookup there, through that site's account.
    expect(await h.tracker.list({ query: `${other}/issue/PROJ-7`, account: accountKey('u-2') })).toMatchObject({ connected: true });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.get', session: { instance: other, account: { id: 'u-2' } } });
  });

  it('refuses a read bound to an account that is no longer current', async () => {
    const h = await harness();
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-2', login: 'bob' } } });
    await connect(h, { token: 'secret-2' });
    const sent = h.calls.length;
    await expect(h.tracker.filters({ account: accountKey('u-1') })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    await expect(h.tracker.list({ savedFilter: 'f-1', account: accountKey('u-1') })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    expect(h.calls).toHaveLength(sent);
    await h.tracker.filters({ account: accountKey('u-2') });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'filters.list', session: { account: { id: 'u-2', login: 'bob' } } });
  });

  it('a provider with long fields pages under the response limit, and the list route returns both pages with their fields', async () => {
    const h = await harness();
    await connect(h);
    // Twenty fields of 1,024 characters each, the schema's bounds.
    const page = (from, count) => Array.from({ length: count }, (_, n) => {
      const identifier = `PROJ-${from + n}`;
      return {
        ...summary(identifier),
        fields: Array.from({ length: 20 }, (_, field) => ({ id: `f-${field}`, label: `Field ${field}`, value: `${identifier}:${field} `.padEnd(1_024, 'x') })),
      };
    });
    const answer = (items, cursor) => ({ ok: true, data: { items, cursor, hasMore: cursor !== null } });
    expect(Buffer.byteLength(JSON.stringify(answer(page(1, TRACKER_PROVIDER_LIST_MAX), null)))).toBeGreaterThan(TRACKER_PROVIDER_RESPONSE_MAX);
    h.answers['items.list'] = (call) => (call.input.cursor === 'page-2' ? answer(page(51, 50), null) : answer(page(1, 50), 'page-2'));
    const registry = createTrackerRegistry([], { foreignIds: [] });
    registry.attachExtension({ descriptor: h.descriptor, load: async () => h.tracker });
    const app = express();
    registerTrackerRoutes(app, { registry });

    const first = (await request(app).get('/api/tracker/ext-youtrack/items/list').expect(200)).body;
    const second = (await request(app).get('/api/tracker/ext-youtrack/items/list').query({ cursor: first.cursor }).expect(200)).body;

    expect(first).toMatchObject({ connected: true, cursor: 'page-2', hasMore: true });
    expect(second).toMatchObject({ connected: true, cursor: null, hasMore: false });
    expect(h.calls.at(-1).request.input.cursor).toBe('page-2');
    expect([...first.items, ...second.items].map((item) => item.identifier)).toEqual(page(1, 100).map((item) => item.identifier));
    expect(second.items.at(-1).fields).toEqual(page(100, 1)[0].fields);
    expect([...first.items, ...second.items].every((item) => item.fields.length === 20)).toBe(true);
  });

  it('a pasted link the patterns claim, or an identifier of the declared shape, reads that one item instead of searching', async () => {
    // The descriptor built for the connected server: its link patterns exist only once the instance is known.
    const h = await harness({ instance: INSTANCE });
    await connect(h);
    const linked = await h.tracker.list({ query: ` ${INSTANCE}/issue/proj-1 `, state: 'open' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.get', input: { id: 'PROJ-1' } });
    expect(linked).toEqual({ connected: true, cursor: null, hasMore: false, items: [expect.objectContaining({ provider: 'ext-youtrack', identifier: 'PROJ-1' })] });
    // The listing's shape: what `items.get` adds stays out of a page.
    expect(linked.items[0]).not.toHaveProperty('description');
    expect(linked.items[0]).not.toHaveProperty('children');
    await h.tracker.list({ query: 'proj-9' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.get', input: { id: 'PROJ-9' } });
    h.answers['items.get'] = () => ({ ok: true, data: { item: null } });
    // A link to an item that is not there is an empty page; a bare word that is
    // no identifier after all is searched (a `short-code` shape claims most words).
    expect(await h.tracker.list({ query: `${INSTANCE}/issue/PROJ-404` })).toEqual({ connected: true, items: [], cursor: null, hasMore: false });
    expect(h.calls.at(-1).request.method).toBe('items.get');
    const searched = await h.tracker.list({ query: 'PROJ-404', state: 'open' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.list', input: { query: 'PROJ-404', state: 'open' } });
    expect(searched.items.map((item) => item.identifier)).toEqual(['PROJ-1']);
    // Another host's link, or free text, is a search like any other.
    await h.tracker.list({ query: 'https://other.example.com/issue/PROJ-1' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.list', input: { query: 'https://other.example.com/issue/PROJ-1' } });
    await h.tracker.list({ query: 'proj 1' });
    expect(h.calls.at(-1).request.method).toBe('items.list');
  });

  it('a read\'s handle sends GET only; a write\'s may send anything', async () => {
    const seen = [];
    const h = await harness({ server: async (url, init) => { seen.push(`${init.method} ${new URL(url).pathname}`); return new Response('{}', { status: 200 }); } });
    await connect(h);
    h.answers['items.get'] = async (request) => {
      const refused = await h.outbound(request, { method: 'POST', path: '/api/issues', body: '{}' });
      const allowed = await h.outbound(request, { method: 'GET', path: '/api/issues/1' });
      return { ok: true, data: { item: refused.status === 403 && allowed.status === 200 ? summary() : null } };
    };
    expect((await h.tracker.get('x')).item).not.toBeNull();
    h.answers['items.updateState'] = async (request) => {
      const written = await h.outbound(request, { method: 'POST', path: '/api/issues/1/state', body: '{}' });
      return { ok: true, data: { item: written.status === 200 ? summary() : null } };
    };
    expect((await h.tracker.updateState({ id: 'x', stateId: 's' })).item).not.toBeNull();
    expect(seen).toEqual(['GET /api/issues/1', 'POST /api/issues/1/state']);
    // The handle carried the stored token to the server, never to the service.
    expect(JSON.stringify(h.calls)).not.toContain('secret-1');
  });

  it('a refused credential writes the account off only when the server gave the 401, at the revision it was read at', async () => {
    const h = await harness({ server: async () => new Response('', { status: 401 }) });
    await connect(h);
    h.answers['items.list'] = () => ({ ok: false, error: { message: 'expired', status: 401 } });
    await expect(h.tracker.list()).rejects.toMatchObject({ code: 'MALFORMED_PROVIDER_RESPONSE' });
    expect((await h.tracker.auth.status()).connected).toBe(true);
    h.answers['items.list'] = async (request) => {
      await h.outbound(request, { method: 'GET', path: '/api/issues' });
      return { ok: false, error: { message: 'expired', status: 401 } };
    };
    await expect(h.tracker.list()).rejects.toMatchObject({ status: 401, kind: 'invalid-token' });
    const status = await h.tracker.auth.status();
    // Written off, not gone: the card shows the account with the reason, on its server, and can remove it.
    expect(status).toMatchObject({ connected: false, accounts: [{ id: accountKey('u-1'), instance: INSTANCE, status: 'invalid', invalidReason: 'unauthorized', current: false }], connect: { instance: INSTANCE } });
    expect(h.warnings.join('\n')).toContain('refused');
    // With every account written off, reads answer disconnected and send nothing.
    const sent = h.calls.length;
    expect(await h.tracker.list()).toEqual({ connected: false });
    expect(await h.tracker.get('id-PROJ-1')).toEqual({ connected: false });
    expect(h.calls).toHaveLength(sent);
    expect(await h.tracker.auth.disconnect()).toEqual({ removed: true });
    expect(await h.tracker.auth.status()).toEqual({ connected: false, connect: expect.objectContaining({ instance: null }) });
    // A delayed 401 for the replaced credential cannot write the replacement off.
    h.answers['auth.probe'] = () => ({ ok: true, data: { supported: true } });
    let release;
    h.answers['items.list'] = async (request) => {
      await h.outbound(request, { method: 'GET', path: '/api/issues' });
      await new Promise((resolve) => { release = resolve; });
      return { ok: false, error: { message: 'expired', status: 401 } };
    };
    await connect(h, { token: 'secret-2' });
    const delayed = h.tracker.list();
    await vi.waitFor(() => expect(release).toBeDefined());
    await connect(h, { token: 'secret-3' });
    release();
    await expect(delayed).rejects.toMatchObject({ status: 401 });
    expect((await h.tracker.auth.status()).connected).toBe(true);
  });

  it('a service that does not answer in time is unavailable, not a refused credential: nothing is written off, and each method gets its own deadline', async () => {
    const h = await harness();
    await connect(h);
    // The proxy gives a timed-out or dropped request `REQUEST_FAILED`, a service that never came up `SERVICE_FAILED`.
    h.failProxyWith(Object.assign(new Error('Guest service request failed.'), { code: 'REQUEST_FAILED' }));
    await expect(h.tracker.list()).rejects.toMatchObject({ status: 503, kind: 'unavailable', code: 'REQUEST_FAILED' });
    await expect(h.tracker.updateState({ id: 'id-PROJ-1', stateId: 's-1' })).rejects.toMatchObject({ status: 503, kind: 'unavailable' });
    await expect(connect(h, { token: 'secret-2' })).rejects.toMatchObject({ status: 503, code: 'TRACKER_UNAVAILABLE' });
    await expect(h.tracker.sessionStatus.post({ kind: 'started', sessionId: 'ses_1', identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com' })).resolves.toMatchObject({ skipped: 'disabled' });
    const status = await h.tracker.auth.status();
    expect(status).toMatchObject({ connected: true, accounts: [{ id: accountKey('u-1'), status: 'valid' }] });
    // The deadline handed to the proxy, and to the handle, is the method's own.
    const byMethod = Object.fromEntries(h.calls.map((call) => [call.request.method, call.params.timeoutMs]));
    expect(byMethod['items.list']).toBe(trackerProviderTimeoutMs('items.list'));
    expect(byMethod['items.updateState']).toBe(trackerProviderTimeoutMs('items.updateState'));
    expect(byMethod['auth.probe']).toBe(trackerProviderTimeoutMs('auth.probe'));
    expect(trackerProviderTimeoutMs('items.updateState')).toBeGreaterThan(trackerProviderTimeoutMs('items.list'));
    // Once the service answers again, the account reads as before.
    h.failProxyWith(null);
    expect((await h.tracker.list()).items).toHaveLength(1);
  });

  it('a paused, removed or unapproved extension is refused before anything is sent and the set is reconciled', async () => {
    const h = await harness();
    await connect(h);
    h.setCatalog(trackerGuest({ enabled: false }));
    await expect(h.tracker.list()).rejects.toMatchObject({ code: 'NO_SERVICE', kind: 'unavailable', status: 503 });
    expect(h.calls.map((call) => call.request.method)).toEqual(['auth.probe', 'auth.verify']);
    expect(h.reconcile.mock.calls.length).toBeGreaterThan(1);
    h.setCatalog(trackerGuest());
    h.failProxyWith(Object.assign(new Error('not running'), { code: 'SERVICE_FAILED' }));
    await expect(h.tracker.list()).rejects.toMatchObject({ code: 'SERVICE_FAILED', kind: 'unavailable' });
  });

  it('reads live summaries in batches of fifty and recognises its links', async () => {
    const h = await harness({ instance: INSTANCE });
    await connect(h);
    const identifiers = Array.from({ length: 60 }, (_, index) => `PROJ-${index + 1}`);
    const result = await h.tracker.liveSummaries(identifiers);
    expect(result.connected && result.items).toHaveLength(60);
    expect(h.calls.filter((call) => call.request.method === 'items.liveSummaries').map((call) => call.request.input.identifiers.length)).toEqual([50, 10]);
    expect(h.tracker.matchUrl('https://yt.example.com/issue/proj-7')).toEqual({ identifier: 'PROJ-7', instance: INSTANCE });
    expect(h.tracker.matchUrl('https://other.example.com/issue/PROJ-7')).toBeNull();
  });

  it('passes a container kind and parent through the mapping', async () => {
    const h = await harness();
    const project = { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project' };
    const parent = { id: 'p-1', key: 'PROJ', name: 'Project' };
    h.answers['containers.list'] = () => ({ ok: true, data: { containers: [project, { id: 'b-1', key: null, name: 'Board', kind: 'board', parent }] } });
    await connect(h);
    expect(await h.tracker.mapping.get()).toEqual({
      connected: true,
      defaultProjectPath: null,
      containers: [
        { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project', projectPath: null },
        { id: 'b-1', key: null, name: 'Board', kind: 'board', parent, projectPath: null },
      ],
    });
  });

  it('merges the stored mapping with the containers the service lists, and keeps preferences', async () => {
    const h = await harness();
    await connect(h);
    expect(await h.tracker.mapping.get()).toEqual({ connected: true, defaultProjectPath: null, containers: [{ id: 'p-1', key: 'PROJ', name: 'Project', projectPath: null }, { id: 'p-2', key: 'OPS', name: 'Ops', projectPath: null }] });
    const saved = await h.tracker.mapping.set({ defaultProjectPath: '/repo', containerProjectPaths: { 'p-2': '/ops', 'p-9': '/gone', 'p-1': '' } });
    expect(saved).toEqual({ connected: true, defaultProjectPath: '/repo', containers: [{ id: 'p-1', key: 'PROJ', name: 'Project', projectPath: null }, { id: 'p-2', key: 'OPS', name: 'Ops', projectPath: '/ops' }] });
    expect(await h.tracker.preferences.get()).toEqual({ sessionComments: false });
    expect(await h.tracker.preferences.set({ sessionComments: true })).toEqual({ sessionComments: true });
  });
});

describe('item comments on an extension tracker', () => {
  const withComments = () => trackerGuest({ tracker: { ...contribution, capabilities: { ...contribution.capabilities, comments: true } } });
  const create = (h, input) => h.tracker.comments.create(input);

  it('forwards a comment through comments.create as the current account, upper-casing the identifier and keeping the body', async () => {
    const h = await harness({ guest: withComments() });
    expect(await create(h, { identifier: 'PROJ-1', body: 'Looks fixed' })).toEqual({ connected: false });
    await connect(h);
    expect(await create(h, { identifier: 'proj-1', body: ' Looks fixed ' })).toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'comments.create', input: { identifier: 'PROJ-1', body: ' Looks fixed ' } });
    expect(h.calls.at(-1).params.granted).toEqual(['service']);
    h.answers['comments.create'] = () => ({ ok: true, data: { comment: null } });
    expect(await create(h, { identifier: 'PROJ-404', body: 'Hi' })).toEqual({ connected: true, comment: null });
  });

  it('refuses an empty body and an identifier of another shape', async () => {
    const h = await harness({ guest: withComments() });
    await connect(h);
    await expect(create(h, { identifier: 'PROJ-1', body: '   ' })).rejects.toMatchObject({ code: 'INVALID', userError: true });
    await expect(create(h, { identifier: 'not an id', body: 'Hi' })).rejects.toMatchObject({ code: 'INVALID', userError: true });
    expect(h.calls.filter((call) => call.request.method === 'comments.create')).toHaveLength(0);
  });

  it('never posts an account\'s draft as another after a server-side switch', async () => {
    const h = await harness({ guest: withComments() });
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-2', login: 'bob' } } });
    await connect(h, { token: 'secret-2' });
    expect((await h.tracker.auth.status()).account.id).toBe(accountKey('u-2'));
    const sent = h.calls.length;
    await expect(create(h, { identifier: 'PROJ-1', body: 'For A', account: accountKey('u-1') })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    expect(h.calls).toHaveLength(sent);
    await h.tracker.auth.activate(accountKey('u-1'));
    expect(await create(h, { identifier: 'PROJ-1', body: 'For A', account: accountKey('u-1') })).toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'comments.create', session: { account: { id: 'u-1' } }, input: { identifier: 'PROJ-1', body: 'For A' } });
  });

  it('posts an item comment to the item\'s own site through that site\'s account, whichever account is active', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ guest: withComments(), instances: [INSTANCE, other] });
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await connect(h, { instance: other });
    await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
    // The item lives on the other site: its comment goes there, bound to the account that lives there.
    expect(await create(h, { identifier: 'PROJ-1', body: 'On B', account: accountKey('u-1', other), instance: other })).toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: other, account: { id: 'u-1' } });
    // A draft written for A's account never goes out through B's.
    const sent = h.calls.length;
    await expect(create(h, { identifier: 'PROJ-1', body: 'For A', account: accountKey('u-1', INSTANCE), instance: other })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    // A site with no usable account is refused, never answered by the active one.
    const onB = (await h.accounts.read('ext-youtrack')).accounts.find((account) => account.key === accountKey('u-1', other));
    await h.accounts.markInvalid('ext-youtrack', onB.key, 'unauthorized', onB.revision);
    await expect(create(h, { identifier: 'PROJ-1', body: 'On B', instance: other })).rejects.toMatchObject({ status: 409, code: 'INSTANCE_NOT_CONNECTED' });
    expect(h.calls).toHaveLength(sent);
  });
});

describe('session comments on an extension tracker', () => {
  const post = (h, input) => h.tracker.sessionStatus.post({ sessionOrigin: 'https://app.example.com', ...input });

  it('posts started, then completed and failure once each, with a link only to a public origin, through comments.create', async () => {
    const h = await harness();
    expect(await post(h, { kind: 'started', sessionId: 'ses_1', identifier: 'proj-1' })).toEqual({ connected: false });
    await connect(h);
    expect(await post(h, { kind: 'started', sessionId: 'ses_1', identifier: 'proj-1' })).toEqual({ connected: true, posted: false, skipped: 'disabled' });
    await h.tracker.preferences.set({ sessionComments: true });
    expect(await post(h, { kind: 'completed', sessionId: 'ses_1', identifier: 'PROJ-1' })).toEqual({ connected: true, posted: false, skipped: 'not-started' });
    expect(await post(h, { kind: 'started', sessionId: 'ses_1', identifier: 'proj-1' })).toEqual({ connected: true, posted: true, commentId: 'c-1' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'comments.create', input: { identifier: 'PROJ-1', body: '[OpenChamber session started](https://app.example.com/?session=ses_1)' } });
    expect(await post(h, { kind: 'started', sessionId: 'ses_1' })).toEqual({ connected: true, posted: false, skipped: 'already-posted' });
    // The runtime posts completed and failure for a started session, without an identifier or origin of its own.
    const runtime = h.tracker.sessionStatus.createRuntime();
    runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'idle' } } });
    runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_other', status: { type: 'idle' } } });
    runtime.processPayload({ type: 'session.error', properties: { sessionID: 'ses_1', error: { name: 'MessageAbortedError' } } });
    await vi.waitFor(() => expect(h.calls.filter((call) => call.request.method === 'comments.create')).toHaveLength(2));
    expect(h.calls.at(-1).request.input.body).toBe('[OpenChamber session completed](https://app.example.com/?session=ses_1)');
    runtime.stop();
    runtime.processPayload({ type: 'session.error', properties: { sessionID: 'ses_1', error: { name: 'Boom' } } });
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect(h.calls.filter((call) => call.request.method === 'comments.create')).toHaveLength(2);
    // A private origin publishes no link.
    expect(await post(h, { kind: 'started', sessionId: 'ses_2', identifier: 'PROJ-2', sessionOrigin: 'http://localhost:3000' })).toEqual({ connected: true, posted: false, skipped: 'origin-not-public' });
    h.answers['comments.create'] = () => ({ ok: true, data: { comment: null } });
    expect(await post(h, { kind: 'started', sessionId: 'ses_3', identifier: 'PROJ-3' })).toEqual({ connected: true, posted: false, skipped: 'issue-not-found' });
    await expect(post(h, { kind: 'started', sessionId: 'ses_4' })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(post(h, { kind: 'started', sessionId: 'ses_5', identifier: 'not an identifier' })).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('posts a session comment to the site its session started on, never to the site active at the end', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ instances: [INSTANCE, other] });
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await connect(h, { instance: other });
    await h.tracker.preferences.set({ sessionComments: true });
    // A session started on A keeps writing to A after the active account switches to B.
    expect(await post(h, { kind: 'started', sessionId: 'ses_a', identifier: 'PROJ-1', instance: INSTANCE })).toMatchObject({ posted: true });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'comments.create', session: { instance: INSTANCE, account: { id: 'u-1' } } });
    await h.tracker.auth.activate(accountKey('u-1', other));
    expect(await post(h, { kind: 'completed', sessionId: 'ses_a' })).toMatchObject({ posted: true });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: INSTANCE });

    // A session started on B keeps writing to B after the active account switches back to A.
    expect(await post(h, { kind: 'started', sessionId: 'ses_b', identifier: 'PROJ-2', instance: other })).toMatchObject({ posted: true });
    await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
    expect(await post(h, { kind: 'completed', sessionId: 'ses_b' })).toMatchObject({ posted: true });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: other });

    // A start without an explicit instance records the site that actually served it.
    expect(await post(h, { kind: 'started', sessionId: 'ses_default', identifier: 'PROJ-4' })).toMatchObject({ posted: true });
    await h.tracker.auth.activate(accountKey('u-1', other));
    expect(await post(h, { kind: 'completed', sessionId: 'ses_default' })).toMatchObject({ posted: true });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: INSTANCE });

    // B is written off: its session is skipped, and A is never asked to take the comment.
    const stored = await h.accounts.read('ext-youtrack');
    const onB = stored.accounts.find((account) => account.key === accountKey('u-1', other));
    await h.accounts.markInvalid('ext-youtrack', onB.key, 'unauthorized', onB.revision);
    const sent = h.calls.length;
    expect(await post(h, { kind: 'started', sessionId: 'ses_c', identifier: 'PROJ-3', instance: other }))
      .toEqual({ connected: true, posted: false, skipped: 'account-not-connected' });
    expect(h.calls).toHaveLength(sent);
  });

  it('an implicit start posts and records on the site it picked, even when the account switches before the post', async () => {
    const other = 'https://other.example.com';
    let switchOnNextRead = null;
    const h = await harness({
      instances: [INSTANCE, other],
      wrapAccounts: (accounts) => ({
        ...accounts,
        sessionRecord: async (...args) => {
          const record = await accounts.sessionRecord(...args);
          switchOnNextRead = armed;
          return record;
        },
        read: async (id) => {
          const hook = switchOnNextRead;
          switchOnNextRead = null;
          if (hook) await hook();
          return accounts.read(id);
        },
      }),
    });
    let armed = null;
    await connect(h);
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona' } } });
    await connect(h, { instance: other });
    await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
    await h.tracker.preferences.set({ sessionComments: true });

    // A is active when the start picks its destination; B becomes active before the post goes out.
    armed = () => h.accounts.activate('ext-youtrack', accountKey('u-1', other));
    expect(await post(h, { kind: 'started', sessionId: 'ses_switch', identifier: 'PROJ-1' })).toMatchObject({ posted: true });
    armed = null;
    expect(h.calls.at(-1).request).toMatchObject({ method: 'comments.create', session: { instance: INSTANCE } });
    expect(await h.accounts.sessionRecord('ext-youtrack', 'ses_switch')).toMatchObject({ instance: INSTANCE, started: true });
    expect(await post(h, { kind: 'completed', sessionId: 'ses_switch' })).toMatchObject({ posted: true });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: INSTANCE });
  });

  it('skips a completion or failure whose record has no trustworthy destination', async () => {
    const h = await harness();
    await connect(h);
    await h.tracker.preferences.set({ sessionComments: true });
    // A record written before starts kept their site cannot say which server to write to.
    await h.accounts.writeSessionRecord('ext-youtrack', 'ses_old', {
      identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com', started: true, completed: false, failure: false,
    });
    const sent = h.calls.length;
    expect(await post(h, { kind: 'completed', sessionId: 'ses_old' })).toEqual({ connected: true, posted: false, skipped: 'instance-unknown' });
    expect(await post(h, { kind: 'failure', sessionId: 'ses_old' })).toEqual({ connected: true, posted: false, skipped: 'instance-unknown' });
    expect(h.calls).toHaveLength(sent);
    await expect(post(h, { kind: 'completed', sessionId: 'ses_old', instance: 'http://insecure.example.com' })).rejects.toMatchObject({ code: 'INSTANCE_INVALID' });
    expect(h.calls).toHaveLength(sent);
  });

  it('two kinds posted at once keep both flags, and a post that finishes after removal leaves no record behind', async () => {
    const h = await harness();
    await connect(h);
    await h.tracker.preferences.set({ sessionComments: true });
    expect(await post(h, { kind: 'started', sessionId: 'ses_1', identifier: 'PROJ-1' })).toMatchObject({ posted: true });
    // A failed turn emits failure and completed together: each read the record before the other wrote.
    const releases = [];
    h.answers['comments.create'] = async () => {
      await new Promise((resolve) => { releases.push(resolve); });
      return { ok: true, data: { comment: { id: `c-${releases.length}` } } };
    };
    const both = Promise.all([post(h, { kind: 'completed', sessionId: 'ses_1' }), post(h, { kind: 'failure', sessionId: 'ses_1' })]);
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    const pair = releases.splice(0);
    pair[0]();
    pair[1]();
    expect((await both).map((answer) => answer.posted)).toEqual([true, true]);
    expect(await h.accounts.sessionRecord('ext-youtrack', 'ses_1')).toMatchObject({ started: true, completed: true, failure: true });
    expect(await post(h, { kind: 'completed', sessionId: 'ses_1' })).toMatchObject({ skipped: 'already-posted' });
    expect(await post(h, { kind: 'failure', sessionId: 'ses_1' })).toMatchObject({ skipped: 'already-posted' });

    // Removal lands while the comment is being posted: the comment goes out, the store section stays gone.
    h.answers['comments.create'] = () => ({ ok: true, data: { comment: { id: 'c-2' } } });
    expect(await post(h, { kind: 'started', sessionId: 'ses_2', identifier: 'PROJ-2' })).toMatchObject({ posted: true });
    h.answers['comments.create'] = async () => {
      h.tracker.dispose();
      await h.accounts.remove('ext-youtrack');
      return { ok: true, data: { comment: { id: 'c-late' } } };
    };
    expect(await post(h, { kind: 'completed', sessionId: 'ses_2' })).toEqual({ connected: true, posted: true, commentId: 'c-late' });
    expect(await h.accounts.read('ext-youtrack')).toBeNull();
  });
});

describe('a service-owned sign-in', () => {
  const login = { kind: 'service', hint: 'Connect your account in the YouTrack panel' };
  const signedIn = (server = { instance: INSTANCE }) => () => ({ ok: true, data: { account: { id: 'u-9', login: 'mona', name: 'Mona' }, ...server } });
  const serviceHarness = async (auth = { login }, instances = contribution.instances) => {
    const h = await harness({ guest: trackerGuest({ tracker: { ...contribution, instances, auth } }) });
    h.answers['auth.status'] = signedIn();
    return h;
  };

  it('a user tracker learns its server from the service, keeps it, and reads through a handle that reaches nothing', async () => {
    const h = await serviceHarness();
    const status = await h.tracker.auth.status();
    expect(status).toMatchObject({ connected: true, account: { id: 'u-9', name: 'Mona', current: true, method: 'service' }, connect: { instance: INSTANCE } });
    expect(h.calls[0].request).toMatchObject({ method: 'auth.status', session: { instance: null, account: null }, input: {} });
    expect((await h.accounts.read('ext-youtrack')).pinnedInstance).toBe(INSTANCE);
    expect(h.reconcile).toHaveBeenCalled();

    let refused;
    h.answers['items.list'] = async (request) => {
      refused = await h.outbound(request, { method: 'GET', path: '/api/issues' });
      return { ok: true, data: { items: [summary()], cursor: null, hasMore: false } };
    };
    expect(await h.tracker.list({})).toMatchObject({ connected: true, items: [{ identifier: 'PROJ-1' }] });
    expect(h.calls.at(-1).request.session).toMatchObject({ instance: INSTANCE, account: { id: 'u-9', login: 'mona' } });
    expect(refused).toMatchObject({ status: 403, body: { error: { code: 'METHOD_NOT_ALLOWED' } } });
  });

  it('a null status hides the account but keeps the server, the mapping and the session comment switch', async () => {
    const h = await serviceHarness();
    await h.tracker.mapping.set({ defaultProjectPath: '/repo', containerProjectPaths: { 'p-2': '/ops' } });
    await h.tracker.preferences.set({ sessionComments: true });
    h.answers['auth.status'] = () => ({ ok: true, data: { account: null } });
    // The kept server is not offered to the card's own sign-in: a typed address may still go elsewhere.
    expect(await h.tracker.auth.status()).toMatchObject({ connected: false, connect: { instance: null } });
    expect((await h.accounts.read('ext-youtrack')).pinnedInstance).toBe(INSTANCE);
    expect(await h.tracker.list({})).toEqual({ connected: false });
    h.answers['auth.status'] = signedIn();
    expect(await h.tracker.mapping.get()).toMatchObject({ connected: true, defaultProjectPath: '/repo', containers: [{ id: 'p-1', projectPath: null }, { id: 'p-2', projectPath: '/ops' }] });
    expect(await h.tracker.preferences.get()).toEqual({ sessionComments: true });
    // Another server's containers are not these: moving there forgets the mapping.
    h.answers['auth.status'] = signedIn({ instance: 'https://other.example.com' });
    expect(await h.tracker.auth.status()).toMatchObject({ connected: true, connect: { instance: 'https://other.example.com' } });
    expect(await h.accounts.mapping('ext-youtrack')).toEqual({ defaultProjectPath: null, containerProjectPaths: {} });
  });

  it('a session that ends asks the service nothing while comments are off or the session never started on an item', async () => {
    const h = await serviceHarness();
    await h.tracker.auth.status();
    const statusCalls = () => h.calls.filter((call) => call.request.method === 'auth.status').length - 1;
    expect(await h.tracker.sessionStatus.post({ kind: 'completed', sessionId: 'ses_9', sessionOrigin: 'https://app.example.com' })).toMatchObject({ skipped: 'disabled' });
    await h.tracker.preferences.set({ sessionComments: true });
    expect(await h.tracker.sessionStatus.post({ kind: 'completed', sessionId: 'ses_9', sessionOrigin: 'https://app.example.com' })).toMatchObject({ skipped: 'not-started' });
    expect(statusCalls()).toBe(0);
    h.answers['comments.create'] = () => ({ ok: true, data: { comment: { id: 'c-1' } } });
    expect(await h.tracker.sessionStatus.post({ kind: 'started', sessionId: 'ses_9', identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com' })).toMatchObject({ posted: true });
    expect(statusCalls()).toBe(1);
    h.answers['auth.status'] = () => ({ ok: true, data: { account: null } });
    expect(await h.tracker.sessionStatus.post({ kind: 'completed', sessionId: 'ses_9', sessionOrigin: 'https://app.example.com' })).toEqual({ connected: false });
  });

  it('an unanswered status is an error, never a signed-out tracker, and a 401 from the service writes nothing off', async () => {
    const h = await serviceHarness();
    h.failProxyWith(Object.assign(new Error('down'), { code: 'SERVICE_FAILED' }));
    await expect(h.tracker.auth.status()).rejects.toMatchObject({ status: 503 });
    h.failProxyWith(null);
    h.answers['items.list'] = () => ({ ok: false, error: { message: 'The API token expired', status: 401 } });
    await expect(h.tracker.list({})).rejects.toMatchObject({ status: 401, message: 'The API token expired' });
    h.answers['items.get'] = () => ({ ok: false, error: { message: 'Signed in as someone else', status: 409, code: 'ACCOUNT_CHANGED' } });
    await expect(h.tracker.get('PROJ-1')).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_CHANGED' });
    expect(await h.tracker.auth.status()).toMatchObject({ connected: true, account: { method: 'service' } });
  });

  it('an error status the service reports reaches the client through the route with its message, and stored accounts stay as they were', async () => {
    const h = await serviceHarness({ token: contribution.auth.token, login });
    await h.tracker.auth.status();
    const registry = createTrackerRegistry([], { foreignIds: [] });
    registry.attachExtension({ descriptor: h.descriptor, load: async () => h.tracker });
    const app = express();
    registerTrackerRoutes(app, { registry });
    const before = await h.accounts.read('ext-youtrack');

    h.answers['items.list'] = () => ({ ok: false, error: { message: 'The API token expired', status: 401 } });
    const expired = await request(app).get('/api/tracker/ext-youtrack/items/list').expect(401);
    expect(expired.body).toMatchObject({ error: 'The API token expired' });
    h.answers['items.get'] = () => ({ ok: false, error: { message: 'Signed in as someone else', status: 409, code: 'ACCOUNT_CHANGED' } });
    const changed = await request(app).get('/api/tracker/ext-youtrack/items/get').query({ id: 'PROJ-1' }).expect(409);
    expect(changed.body).toEqual({ error: 'Signed in as someone else', code: 'ACCOUNT_CHANGED' });

    expect(await h.accounts.read('ext-youtrack')).toEqual(before);
    expect((await request(app).get('/api/tracker/ext-youtrack/auth/status').expect(200)).body).toMatchObject({ connected: true, account: { method: 'service' } });
  });

  it('a session comment record stays on the server it started on: signed out, then on another server, then back', async () => {
    const OTHER = 'https://other.example.com';
    const h = await serviceHarness();
    await h.tracker.auth.status();
    await h.tracker.preferences.set({ sessionComments: true });
    const posts = () => h.calls.filter((call) => call.request.method === 'comments.create').map((call) => call.request.session.instance);
    const end = { kind: 'completed', sessionId: 'ses_1', sessionOrigin: 'https://app.example.com' };
    expect(await h.tracker.sessionStatus.post({ kind: 'started', sessionId: 'ses_1', identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com' })).toMatchObject({ posted: true });

    h.answers['auth.status'] = () => ({ ok: true, data: { account: null } });
    expect(await h.tracker.sessionStatus.post(end)).toEqual({ connected: false });
    // PROJ-1 on the other server is another item: the session's end is not posted there, and its record is not touched.
    h.answers['auth.status'] = signedIn({ instance: OTHER });
    expect(await h.tracker.sessionStatus.post(end)).toEqual({ connected: true, posted: false, skipped: 'other-server' });
    expect(await h.tracker.sessionStatus.post({ ...end, kind: 'failure' })).toEqual({ connected: true, posted: false, skipped: 'other-server' });
    expect(posts()).toEqual([INSTANCE]);
    expect(await h.accounts.sessionRecord('ext-youtrack', 'ses_1')).toMatchObject({ instance: INSTANCE, started: true, completed: false, failure: false });
    // A session started there posts there.
    expect(await h.tracker.sessionStatus.post({ kind: 'started', sessionId: 'ses_2', identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com' })).toMatchObject({ posted: true });
    expect(posts()).toEqual([INSTANCE, OTHER]);

    h.answers['auth.status'] = signedIn();
    expect(await h.tracker.sessionStatus.post(end)).toMatchObject({ posted: true });
    expect(posts()).toEqual([INSTANCE, OTHER, INSTANCE]);
    expect(await h.accounts.sessionRecord('ext-youtrack', 'ses_1')).toMatchObject({ instance: INSTANCE, completed: true });
    expect(await h.tracker.sessionStatus.post({ ...end, sessionId: 'ses_2' })).toEqual({ connected: true, posted: false, skipped: 'other-server' });
  });

  it('a server switch that lands while a session comment is being posted keeps each server\'s record to itself', async () => {
    const OTHER = 'https://other.example.com';
    const h = await serviceHarness();
    await h.tracker.auth.status();
    await h.tracker.preferences.set({ sessionComments: true });
    // The started comment goes out on the first server; before it is recorded, the session's record lands for the other one.
    h.answers['comments.create'] = async () => {
      await h.accounts.writeSessionRecord('ext-youtrack', 'ses_1', { instance: OTHER, identifier: 'OPS-9', sessionOrigin: 'https://app.example.com', started: true, completed: false, failure: false });
      return { ok: true, data: { comment: { id: 'c-1' } } };
    };
    await h.tracker.sessionStatus.post({ kind: 'started', sessionId: 'ses_1', identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com' });
    expect(await h.accounts.sessionRecord('ext-youtrack', 'ses_1')).toEqual({ instance: OTHER, identifier: 'OPS-9', sessionOrigin: 'https://app.example.com', started: true, completed: false, failure: false });
    // The completion resolves the server it sends to before it reads the record's item, so OPS-9 never goes to the first server.
    h.answers['comments.create'] = () => ({ ok: true, data: { comment: { id: 'c-2' } } });
    expect(await h.tracker.sessionStatus.post({ kind: 'completed', sessionId: 'ses_1', sessionOrigin: 'https://app.example.com' })).toEqual({ connected: true, posted: false, skipped: 'other-server' });
    expect(h.calls.filter((call) => call.request.method === 'comments.create')).toHaveLength(1);
  });

  it('a pasted link to the server the descriptor names finds nothing once the service has moved to another one', async () => {
    const h = await harness({ guest: trackerGuest({ tracker: { ...contribution, auth: { login } } }), instance: INSTANCE });
    h.answers['auth.status'] = signedIn();
    await h.tracker.auth.status();
    expect(await h.tracker.list({ query: `${INSTANCE}/issue/PROJ-1` })).toMatchObject({ items: [{ identifier: 'PROJ-1' }] });
    // The descriptor still matches the first server's links; the service now answers for another.
    h.answers['auth.status'] = signedIn({ instance: 'https://other.example.com' });
    const before = h.calls.length;
    expect(await h.tracker.list({ query: `${INSTANCE}/issue/PROJ-1` })).toEqual({ connected: true, items: [], cursor: null, hasMore: false });
    expect(h.calls.slice(before).map((call) => call.request.method)).toEqual(['auth.status']);
  });

  it('the server the service names follows the rules of a typed one, and a fixed tracker keeps its own', async () => {
    const h = await serviceHarness();
    for (const server of [{ instance: 'http://yt.example.com' }, { instance: 'https://yt.example.com/issues' }, {}]) {
      h.answers['auth.status'] = signedIn(server);
      await expect(h.tracker.auth.status()).rejects.toMatchObject({ status: 502, code: 'MALFORMED_PROVIDER_RESPONSE' });
    }
    const fixed = await serviceHarness({ login }, { kind: 'fixed', origin: INSTANCE });
    fixed.answers['auth.status'] = signedIn({});
    expect(await fixed.tracker.auth.status()).toMatchObject({ connected: true, connect: { instance: INSTANCE } });
    expect(fixed.calls[0].request.session.instance).toBe(INSTANCE);
    fixed.answers['auth.status'] = signedIn({ instance: 'https://other.example.com' });
    await expect(fixed.tracker.auth.status()).rejects.toMatchObject({ status: 502 });
  });

  it('a token account connected on the card is used first, and the service login takes over once it is disconnected', async () => {
    const h = await serviceHarness({ token: contribution.auth.token, login });
    await connect(h);
    const before = h.calls.length;
    expect(await h.tracker.auth.status()).toMatchObject({ connected: true, account: { id: accountKey('u-1'), method: 'token' } });
    expect(h.calls.slice(before).map((call) => call.request.method)).not.toContain('auth.status');
    await h.tracker.mapping.set({ defaultProjectPath: '/repo', containerProjectPaths: {} });
    expect(await h.tracker.auth.disconnect()).toEqual({ removed: true });
    expect(await h.tracker.auth.status()).toMatchObject({ connected: true, account: { id: 'u-9', method: 'service' }, connect: { instance: INSTANCE } });
    expect(await h.accounts.mapping('ext-youtrack')).toMatchObject({ defaultProjectPath: '/repo' });
  });
});

describe('the browser sign-in of an extension tracker', () => {
  const minted = { access_token: 'at-1', refresh_token: 'rt-1', token_type: 'bearer', expires_in: 3600 };
  const tokenServer = (payload = minted) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })));

  it('needs the saved client, returns the authorize URL, and the callback stores the account the service names', async () => {
    const h = await harness();
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', instance: INSTANCE })).rejects.toMatchObject({ code: 'CLIENT_MISSING' });
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: null, instance: INSTANCE })).rejects.toMatchObject({ code: 'ORIGIN_REQUIRED' });
    const withClient = await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    expect(withClient).toMatchObject({ instance: INSTANCE, hasClient: true, accounts: [] });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    const url = new URL(started.authorizationUrl);
    expect(`${url.origin}${url.pathname}`).toBe('https://yt.example.com/hub/api/rest/oauth2/auth');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example.com/api/tracker/ext-youtrack/oauth/callback');
    expect(url.searchParams.get('scope')).toBe('YouTrack');

    tokenServer();
    await expect(h.tracker.auth.completeAuthorization({ code: 'c', state: 'wrong', error: '', errorDescription: '' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });
    const view = await h.tracker.auth.completeAuthorization({ code: 'code-1', state: url.searchParams.get('state'), error: '', errorDescription: '' });
    expect(view).toMatchObject({ instance: INSTANCE, activeAccountId: accountKey('u-1'), accounts: [{ id: accountKey('u-1'), method: 'oauth', status: 'valid' }] });
    // The exchange went to the token endpoint resolved against the instance, with the verifier; the service saw the bearer only through the handle.
    const exchange = fetch.mock.calls[0];
    expect(String(exchange[0])).toBe('https://yt.example.com/hub/api/rest/oauth2/token');
    expect(Object.fromEntries(new URLSearchParams(exchange[1].body))).toMatchObject({ grant_type: 'authorization_code', code: 'code-1', client_id: 'client-1', client_secret: 's3' });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'auth.verify', session: { instance: INSTANCE, account: null } });
    expect(JSON.stringify(h.calls)).not.toContain('at-1');
    // The account then reads through the OAuth bearer.
    await h.tracker.list();
    expect(h.calls.at(-1).request.session.account).toEqual({ id: 'u-1', login: 'mona' });
    // A denied sign-in says so only for the sign-in it names; the callback is public, so
    // a denial with a state nobody issued cancels nothing, not even a token connect in flight.
    const again = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    const againState = new URL(again.authorizationUrl).searchParams.get('state');
    let release;
    h.answers['auth.verify'] = async () => {
      await new Promise((resolve) => { release = resolve; });
      return { ok: true, data: { account: { id: 'u-2', login: 'bob' } } };
    };
    const tokenConnect = connect(h, { token: 'secret-2' });
    await vi.waitFor(() => expect(release).toBeDefined());
    await expect(h.tracker.auth.completeAuthorization({ code: '', state: 'x', error: 'access_denied', errorDescription: 'The user said no' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });
    release();
    expect(await tokenConnect).toMatchObject({ activeAccountId: accountKey('u-2') });
    await expect(h.tracker.auth.completeAuthorization({ code: '', state: againState, error: 'access_denied', errorDescription: 'The user said no' })).rejects.toMatchObject({ code: 'OAUTH_DENIED', message: 'The user said no' });
    await expect(h.tracker.auth.completeAuthorization({ code: '', state: againState, error: 'access_denied', errorDescription: '' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });
  });

  it('a denied sign-in cancels only its own connect: a token connect started after it still lands', async () => {
    const h = await harness();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    const state = new URL(started.authorizationUrl).searchParams.get('state');
    // The user gives up on the browser and pastes a token instead; its verification is still running when the denial arrives.
    let release;
    h.answers['auth.verify'] = async () => {
      await new Promise((resolve) => { release = resolve; });
      return { ok: true, data: { account: { id: 'u-2', login: 'bob' } } };
    };
    const tokenConnect = connect(h, { token: 'secret-2' });
    await vi.waitFor(() => expect(release).toBeDefined());
    await expect(h.tracker.auth.completeAuthorization({ code: '', state, error: 'access_denied', errorDescription: 'no' })).rejects.toMatchObject({ code: 'OAUTH_DENIED' });
    release();
    expect(await tokenConnect).toMatchObject({ activeAccountId: accountKey('u-2') });
  });

  it('a client saved before any account starts a sign-in there; once an account exists its server is the only one', async () => {
    const h = await harness();
    await h.tracker.auth.setOAuthClient({ instance: 'https://typo.example.com', clientId: 'client-1', clientSecret: 's3' });
    // The card keeps asking for the address: a mistyped one is corrected by typing again.
    expect((await h.tracker.auth.status()).connect).toMatchObject({ instance: null, hasClient: true });
    const early = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    expect(new URL(early.authorizationUrl).origin).toBe('https://typo.example.com');

    const view = await connect(h);
    expect(view.instance).toBe(INSTANCE);
    // The saved client is on another server, so this server still needs one of its own.
    expect((await h.tracker.auth.status()).connect).toMatchObject({ instance: INSTANCE, hasClient: false });
    // A single connected site still stands: the saved client for another server does not switch the sign-in.
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' })).rejects.toMatchObject({ code: 'CLIENT_MISSING' });
    await expect(h.tracker.auth.setOAuthClient({ instance: 'https://other.example.com', clientId: 'client-2' })).rejects.toMatchObject({ code: 'INSTANCE_MISMATCH' });
    const client = await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    expect(client).toMatchObject({ instance: INSTANCE, hasClient: true });
  });

  it('a disconnect between start and callback wins; the saved client stays until the last account leaves', async () => {
    const h = await harness();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    const state = new URL(started.authorizationUrl).searchParams.get('state');
    await h.tracker.auth.disconnect();
    tokenServer();
    await expect(h.tracker.auth.completeAuthorization({ code: 'code-1', state, error: '', errorDescription: '' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });
    // Nothing was connected, so the client the user just saved is still there, and a new sign-in starts.
    expect((await h.tracker.auth.status()).connect.hasClient).toBe(true);
    const again = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    await h.tracker.auth.completeAuthorization({ code: 'code-2', state: new URL(again.authorizationUrl).searchParams.get('state'), error: '', errorDescription: '' });
    expect((await h.tracker.auth.status()).connected).toBe(true);
    // Disconnecting the last account forgets the server and the client with it.
    await h.tracker.auth.disconnect();
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', instance: INSTANCE })).rejects.toMatchObject({ code: 'CLIENT_MISSING' });
  });

  it('renews an access token about to lapse before a call, against the revision it read, and keeps the account on a failed renewal', async () => {
    const h = await harness();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    tokenServer({ ...minted, expires_in: 30 });
    await h.tracker.auth.completeAuthorization({ code: 'code-1', state: new URL(started.authorizationUrl).searchParams.get('state'), error: '', errorDescription: '' });
    const before = (await h.accounts.read('ext-youtrack')).accounts[0];
    expect(before.credential).toMatchObject({ kind: 'oauth', accessToken: 'at-1', refreshToken: 'rt-1' });

    tokenServer({ access_token: 'at-2', refresh_token: 'rt-2', token_type: 'bearer', expires_in: 3600 });
    await h.tracker.list();
    const after = (await h.accounts.read('ext-youtrack')).accounts[0];
    expect(after.credential).toMatchObject({ accessToken: 'at-2', refreshToken: 'rt-2' });
    expect(after.revision).not.toBe(before.revision);
    expect(Object.fromEntries(new URLSearchParams(fetch.mock.calls[0][1].body))).toEqual({ grant_type: 'refresh_token', refresh_token: 'rt-1', client_id: 'client-1', client_secret: 's3' });
    // Fresh enough now: no second renewal.
    await h.tracker.list();
    expect(fetch).toHaveBeenCalledTimes(1);
    // A renewal the endpoint refuses leaves the account as it is; the call goes out with the old token.
    h.tick(3600 * 1000);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })));
    await h.tracker.list();
    expect((await h.accounts.read('ext-youtrack')).accounts[0].credential.accessToken).toBe('at-2');
    expect(h.warnings.join('\n')).toContain('could not be renewed');
  });

  it('a renewal, a failed lookup and the fallback list that pass forty-five seconds still answer', async () => {
    expect(GUEST_TRACKER_TIMEOUT_MS).toBeGreaterThan(TRACKER_READ_BACKSTOP_MS);
    expect(TRACKER_READ_BACKSTOP_MS).toBeGreaterThan(45_000);
    const target = { authorizeUrl: `${INSTANCE}/hub/api/rest/oauth2/auth`, tokenUrl: `${INSTANCE}/hub/api/rest/oauth2/token` };
    const stored = {
      instance: INSTANCE,
      activeAccountId: 'u-1',
      accounts: [{
        id: 'u-1', login: 'mona', status: 'valid', connectedAt: 1, revision: 1,
        credential: { kind: 'oauth', accessToken: 'at-1', refreshToken: 'rt-1', expiresAt: 0, target },
      }],
    };
    const h = await harness({
      wrapAccounts: (accounts) => ({
        ...accounts,
        read: async () => stored,
        readClient: async () => ({ id: 'client-1', secret: 's3' }),
        updateCredential: async () => 2,
      }),
    });
    const afterFakeTimer = (ms, value) => new Promise((resolve) => {
      // oxlint-disable-next-line openchamber/no-real-waits-in-tests -- the test advances the fake clock itself
      setTimeout(() => resolve(value), ms);
    });
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => afterFakeTimer(20_000, new Response(JSON.stringify({ access_token: 'at-2', refresh_token: 'rt-2', token_type: 'bearer', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } }))));
      h.answers['items.get'] = () => afterFakeTimer(20_000, { ok: true, data: { item: null } });
      h.answers['items.list'] = () => afterFakeTimer(6_000, { ok: true, data: { items: [summary()], cursor: null, hasMore: false } });
      const listing = h.tracker.list({ query: 'PROJ-1' });
      for (let step = 0; step < 8; step += 1) await vi.advanceTimersByTimeAsync(10_000);
      await expect(listing).resolves.toMatchObject({ connected: true, items: [{ identifier: 'PROJ-1' }] });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a renewal that lands after the account was replaced writes nothing: the newer credential stands', async () => {
    const h = await harness();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' });
    tokenServer({ ...minted, expires_in: 30 });
    await h.tracker.auth.completeAuthorization({ code: 'code-1', state: new URL(started.authorizationUrl).searchParams.get('state'), error: '', errorDescription: '' });
    // The renewal waits at the token endpoint; meanwhile the same user connects again with a pasted token.
    let releaseRefresh;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => {
      releaseRefresh = () => resolve(new Response(JSON.stringify({ access_token: 'at-stale', refresh_token: 'rt-stale', token_type: 'bearer', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } }));
    })));
    const listing = h.tracker.list();
    await vi.waitFor(() => expect(releaseRefresh).toBeDefined());
    await connect(h, { token: 'secret-new' });
    releaseRefresh();
    await listing;
    const stored = await h.accounts.read('ext-youtrack');
    expect(stored.accounts).toHaveLength(1);
    expect(stored.accounts[0].credential).toMatchObject({ kind: 'token', token: 'secret-new' });
    expect(JSON.stringify(stored)).not.toContain('at-stale');
    expect(h.calls.at(-1).request).toMatchObject({ method: 'items.list', session: { account: { id: 'u-1' } } });
  });
});

describe('a detached extension tracker', () => {
  it('refuses account writes still in flight after dispose', async () => {
    const h = await harness();
    h.tracker.dispose();
    await expect(connect(h)).rejects.toMatchObject({ status: 404, code: 'UNKNOWN_TRACKER' });
    await expect(h.tracker.list()).rejects.toMatchObject({ status: 404, code: 'UNKNOWN_TRACKER' });
  });

  it('a client saved while removal lands never recreates the store section: the secret does not outlive the uninstall', async () => {
    let removal = null;
    const h = await harness({
      // Removal lands between the adapter's read of the store and its write.
      wrapAccounts: (accounts) => ({
        ...accounts,
        read: async (...args) => {
          const stored = await accounts.read(...args);
          if (removal) await removal();
          return stored;
        },
      }),
    });
    removal = async () => { removal = null; h.tracker.dispose(); await h.accounts.remove('ext-youtrack'); };
    await expect(h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' })).rejects.toMatchObject({ code: 'UNKNOWN_TRACKER' });
    expect(await h.accounts.read('ext-youtrack')).toBeNull();
  });
});

describe('what an answer says about the account', () => {
  const listed = (health) => ({ ok: true, data: { items: [summary()], cursor: null, hasMore: false }, ...(health ? { health } : {}) });

  it('records the report on the account, keeps it through answers that say nothing, and clears it on ok', async () => {
    const h = await harness();
    await connect(h);
    h.answers['items.list'] = () => listed({ state: 'needs-attention', reason: 'The token was revoked' });
    await h.tracker.list();
    expect((await h.tracker.auth.status()).account).toMatchObject({ status: 'valid', health: { state: 'needs-attention', reason: 'The token was revoked' } });

    h.answers['items.list'] = () => listed();
    await h.tracker.list();
    expect((await h.tracker.auth.status()).account.health).toMatchObject({ reason: 'The token was revoked' });

    h.answers['items.list'] = () => listed({ state: 'ok' });
    await h.tracker.list();
    expect((await h.tracker.auth.status()).account.health).toBeUndefined();
  });

  it('records a report that rides an item read', async () => {
    const h = await harness();
    await connect(h);
    h.answers['items.get'] = () => ({ ok: true, data: { item: summary() }, health: { state: 'needs-attention', reason: 'The site now needs an SSO sign-in' } });
    await h.tracker.get('id-PROJ-1');
    expect((await h.tracker.auth.status()).account.health).toMatchObject({ reason: 'The site now needs an SSO sign-in' });
  });

  it('refuses a report OpenChamber cannot use without passing the answer on', async () => {
    const h = await harness();
    await connect(h);
    h.answers['items.list'] = () => listed({ state: 'needs-attention', reason: 'x'.repeat(257) });
    await expect(h.tracker.list()).rejects.toMatchObject({ status: 502, code: 'MALFORMED_PROVIDER_RESPONSE' });
    expect((await h.tracker.auth.status()).account.health).toBeUndefined();
  });

  it('announces a committed report and its clear, but not an identical repeat', async () => {
    const changes = vi.fn();
    const h = await harness({ healthChanged: changes });
    await connect(h);
    changes.mockClear();
    h.answers['items.list'] = () => listed({ state: 'needs-attention', reason: 'The token was revoked' });
    await h.tracker.list();
    expect(changes).toHaveBeenCalledTimes(1);

    await h.tracker.list();
    expect(changes).toHaveBeenCalledTimes(1);

    h.answers['items.list'] = () => listed({ state: 'ok' });
    await h.tracker.list();
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('ignores a report from a probe or a verify that has no stored account yet', async () => {
    const changes = vi.fn();
    const h = await harness({ healthChanged: changes });
    h.answers['auth.probe'] = () => ({ ok: true, data: { supported: true }, health: { state: 'needs-attention', reason: 'probe' } });
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-1', login: 'mona', name: 'Mona' } }, health: { state: 'needs-attention', reason: 'verify' } });
    await connect(h);
    expect(changes).not.toHaveBeenCalled();
    expect((await h.tracker.auth.status()).account.health).toBeUndefined();
  });
});

describe('reconnecting a stored account', () => {
  const minted = { access_token: 'at-1', refresh_token: 'rt-1', token_type: 'bearer', expires_in: 3600 };
  const tokenServer = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(minted), { status: 200, headers: { 'content-type': 'application/json' } })));
  const verifiesAs = (h, id) => { h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id, login: id === 'u-1' ? 'mona' : 'bob' } } }); };
  const stateOf = (started) => new URL(started.authorizationUrl).searchParams.get('state');

  /** Two stored accounts, u-2 active, both with a warning. */
  const twoWarned = async (options) => {
    const h = await harness(options);
    await connect(h, { token: 'secret-1' });
    verifiesAs(h, 'u-2');
    await connect(h, { token: 'secret-2' });
    await h.accounts.setHealth('ext-youtrack', accountKey('u-1'), { state: 'needs-attention', reason: 'u-1 was revoked' });
    await h.accounts.setHealth('ext-youtrack', accountKey('u-2'), { state: 'needs-attention', reason: 'u-2 was revoked' });
    return h;
  };
  const stored = async (h) => {
    const tracker = await h.accounts.read('ext-youtrack');
    const byId = Object.fromEntries(tracker.accounts.map((account) => [account.providerId, account]));
    return { active: tracker.activeAccountId, byId };
  };

  it('a token that signs in someone else is refused and changes no account; the right one replaces only its account', async () => {
    const h = await twoWarned();
    verifiesAs(h, 'u-2');
    await expect(connect(h, { token: 'wrong', accountId: accountKey('u-1') })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    let after = await stored(h);
    expect(after.active).toBe(accountKey('u-2'));
    expect(after.byId['u-1'].credential.token).toBe('secret-1');
    expect(after.byId['u-2'].credential.token).toBe('secret-2');
    expect(after.byId['u-1'].health).toMatchObject({ reason: 'u-1 was revoked' });
    expect(after.byId['u-2'].health).toMatchObject({ reason: 'u-2 was revoked' });

    verifiesAs(h, 'u-1');
    await connect(h, { token: 'fresh-1', accountId: accountKey('u-1') });
    after = await stored(h);
    expect(after.active).toBe(accountKey('u-2'));
    expect(after.byId['u-1'].credential.token).toBe('fresh-1');
    expect(after.byId['u-1'].health).toBeUndefined();
    expect(after.byId['u-2'].credential.token).toBe('secret-2');
    expect(after.byId['u-2'].health).toMatchObject({ reason: 'u-2 was revoked' });
  });

  it('a browser sign-in as someone else is refused at the callback and changes no account', async () => {
    const h = await twoWarned();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    tokenServer();
    verifiesAs(h, 'u-2');
    await expect(h.tracker.auth.completeAuthorization({ code: 'c', state: stateOf(started), error: '', errorDescription: '' })).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_MISMATCH' });
    let after = await stored(h);
    expect(after.active).toBe(accountKey('u-2'));
    expect(after.byId['u-2'].credential).toMatchObject({ kind: 'token', token: 'secret-2' });
    expect(after.byId['u-1'].health).toMatchObject({ reason: 'u-1 was revoked' });
    expect(after.byId['u-2'].health).toMatchObject({ reason: 'u-2 was revoked' });

    const again = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    verifiesAs(h, 'u-1');
    await h.tracker.auth.completeAuthorization({ code: 'c', state: stateOf(again), error: '', errorDescription: '' });
    after = await stored(h);
    expect(after.active).toBe(accountKey('u-2'));
    expect(after.byId['u-1'].credential).toMatchObject({ kind: 'oauth', accessToken: 'at-1' });
    expect(after.byId['u-1'].health).toBeUndefined();
    expect(after.byId['u-2'].health).toMatchObject({ reason: 'u-2 was revoked' });
  });

  it('Cancel withdraws the browser sign-in: a callback after it and an exchange still in flight both change nothing', async () => {
    const h = await twoWarned();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    verifiesAs(h, 'u-1');
    tokenServer();

    // A callback that arrives after Cancel.
    const first = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    expect(h.tracker.auth.cancel({ attempt: 'someone-else' })).toEqual({ cancelled: false });
    expect(h.tracker.auth.cancel({ attempt: first.attempt })).toEqual({ cancelled: true });
    await expect(h.tracker.auth.completeAuthorization({ code: 'c', state: stateOf(first), error: '', errorDescription: '' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });

    // An exchange already at the token endpoint when Cancel lands.
    const second = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    let releaseExchange;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => {
      releaseExchange = () => resolve(new Response(JSON.stringify(minted), { status: 200, headers: { 'content-type': 'application/json' } }));
    })));
    const completing = h.tracker.auth.completeAuthorization({ code: 'c', state: stateOf(second), error: '', errorDescription: '' });
    await vi.waitFor(() => expect(releaseExchange).toBeDefined());
    expect(h.tracker.auth.cancel({ attempt: second.attempt })).toEqual({ cancelled: true });
    releaseExchange();
    await expect(completing).rejects.toMatchObject({ status: 409, code: 'CONNECT_SUPERSEDED' });

    const after = await stored(h);
    expect(after.active).toBe(accountKey('u-2'));
    expect(after.byId['u-1'].credential).toMatchObject({ kind: 'token', token: 'secret-1' });
    expect(after.byId['u-1'].health).toMatchObject({ reason: 'u-1 was revoked' });
    expect(after.byId['u-2'].health).toMatchObject({ reason: 'u-2 was revoked' });
  });

  it('Cancel reaches a sign-in an earlier adapter started, and an old Cancel never withdraws a newer sign-in', async () => {
    const h = await twoWarned();
    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    verifiesAs(h, 'u-1');
    tokenServer();

    // The extension updates while the browser sign-in is pending; Cancel lands on the new adapter.
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    const replacement = h.build();
    expect(replacement.auth.cancel({ attempt: started.attempt })).toEqual({ cancelled: true });
    await expect(replacement.auth.completeAuthorization({ code: 'c', state: stateOf(started), error: '', errorDescription: '' })).rejects.toMatchObject({ code: 'STATE_MISMATCH' });
    expect((await stored(h)).byId['u-1'].credential).toMatchObject({ kind: 'token', token: 'secret-1' });

    const older = await replacement.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    const newer = await replacement.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-1') });
    expect(h.tracker.auth.cancel({ attempt: older.attempt })).toEqual({ cancelled: false });
    await replacement.auth.completeAuthorization({ code: 'c', state: stateOf(newer), error: '', errorDescription: '' });
    expect((await stored(h)).byId['u-1'].credential).toMatchObject({ kind: 'oauth', accessToken: 'at-1' });
  });

  it('a reconnect and an activation that clear a warning tell open cards to reread', async () => {
    const changes = vi.fn();
    const h = await twoWarned({ healthChanged: changes });
    changes.mockClear();
    verifiesAs(h, 'u-1');
    await connect(h, { token: 'fresh-1', accountId: accountKey('u-1') });
    expect(changes).toHaveBeenCalledTimes(1);
    await h.tracker.auth.activate(accountKey('u-2'));
    expect(changes).toHaveBeenCalledTimes(2);
    expect((await stored(h)).byId['u-2'].health).toBeUndefined();
    // Nothing left to clear, nothing announced.
    await h.tracker.auth.activate(accountKey('u-1'));
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('a reconnect runs on the site its account was verified on, and the warning it clears is that site\'s', async () => {
    const other = 'https://other.example.com';
    const h = await harness({ instances: [INSTANCE, other] });
    await connect(h);
    verifiesAs(h, 'u-1');
    await connect(h, { instance: other, token: 'secret-b' });
    await h.tracker.auth.activate(accountKey('u-1', INSTANCE));
    // The same provider account on B reports a problem: only B's account carries it.
    h.answers['items.list'] = () => ({ ok: true, data: { items: [], cursor: null, hasMore: false }, health: { state: 'needs-attention', reason: 'B revoked the token' } });
    await h.tracker.list({ instance: other });
    let status = await h.tracker.auth.status();
    expect(status.accounts.find((account) => account.id === accountKey('u-1', other)).health).toMatchObject({ reason: 'B revoked the token' });
    expect(status.accounts.find((account) => account.id === accountKey('u-1', INSTANCE)).health).toBeUndefined();

    // Another typed server is refused before anything is sent; nothing typed signs in again on B.
    const sent = h.calls.length;
    await expect(connect(h, { instance: INSTANCE, token: 'fresh', accountId: accountKey('u-1', other) })).rejects.toMatchObject({ status: 409, code: 'INSTANCE_MISMATCH' });
    expect(h.calls).toHaveLength(sent);
    await h.tracker.auth.connectToken({ token: 'fresh-b', accountId: accountKey('u-1', other) });
    expect(h.calls.at(-1).request).toMatchObject({ method: 'auth.verify', session: { instance: other } });
    const accounts = (await h.accounts.read('ext-youtrack')).accounts;
    expect(accounts.find((account) => account.key === accountKey('u-1', other)).credential.token).toBe('fresh-b');
    expect(accounts.find((account) => account.key === accountKey('u-1', INSTANCE)).credential.token).toBe('secret-1');
    status = await h.tracker.auth.status();
    expect(status.account.id).toBe(accountKey('u-1', INSTANCE));
    expect(status.accounts.find((account) => account.id === accountKey('u-1', other)).health).toBeUndefined();
  });

  it('a full tracker still reconnects a stored account by token or browser, and refuses a new one or an unknown one', async () => {
    const h = await harness();
    for (let index = 1; index <= 32; index += 1) {
      h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: `u-${index}`, login: `user${index}` } } });
      await connect(h, { token: `secret-${index}` });
    }
    h.answers['auth.verify'] = () => ({ ok: true, data: { account: { id: 'u-5', login: 'user5' } } });
    await connect(h, { token: 'fresh-5', accountId: accountKey('u-5') });
    expect((await stored(h)).byId['u-5'].credential.token).toBe('fresh-5');

    await h.tracker.auth.setOAuthClient({ instance: INSTANCE, clientId: 'client-1', clientSecret: 's3' });
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com' })).rejects.toMatchObject({ code: 'ACCOUNTS_FULL' });
    await expect(h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-99') })).rejects.toMatchObject({ status: 404, code: 'ACCOUNT_NOT_FOUND' });
    const started = await h.tracker.auth.start({ origin: 'web', callbackOrigin: 'https://app.example.com', accountId: accountKey('u-5') });
    tokenServer();
    await h.tracker.auth.completeAuthorization({ code: 'c', state: stateOf(started), error: '', errorDescription: '' });
    expect((await stored(h)).byId['u-5'].credential).toMatchObject({ kind: 'oauth', accessToken: 'at-1' });
    expect((await h.tracker.auth.status()).accounts).toHaveLength(32);
  });

  it('the account view carries the stored login, so a basic-auth reconnect can fill in the username', async () => {
    const basic = { ...contribution, auth: { token: { header: 'authorization', scheme: 'basic', username: true } } };
    const h = await harness({ guest: trackerGuest({ tracker: basic }) });
    await connect(h, { username: 'mona@corp' });
    const status = await h.tracker.auth.status();
    expect(status.account.login).toBe('mona@corp');
    expect(status.accounts[0].login).toBe('mona@corp');
  });
});
