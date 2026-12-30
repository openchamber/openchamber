import fs from 'fs';
import os from 'os';
import path from 'path';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LINEAR_TRACKER_DESCRIPTOR } from '../linear/tracker.js';
import { createTrackerRegistry } from './registry.js';
import { TrackerRouteError } from './route-error.js';
import { registerTrackerRoutes } from './routes.js';
import { createServerPublicOriginResolver } from './session-origin.js';

const descriptorFor = (id, capabilities = {}) => {
  const descriptor = structuredClone(LINEAR_TRACKER_DESCRIPTOR);
  return { ...descriptor, id, name: id, capabilities: { ...descriptor.capabilities, ...capabilities } };
};

const item = { provider: 'fake', id: 'u-1', identifier: 'ENG-12', title: 'Broken login', url: 'https://fake.test/ENG-12', state: null };

const fakeTracker = () => ({
  auth: {
    status: vi.fn(async () => ({ connected: true, account: null, accounts: [] })),
    start: vi.fn(async () => ({ authorizationUrl: 'https://fake.test/authorize', expiresIn: 600 })),
    disconnect: vi.fn(async () => ({ removed: true })),
    activate: vi.fn(async (accountId) => (accountId === 'known' ? { connected: true, accounts: [] } : null)),
  },
  list: vi.fn(async () => ({ connected: true, items: [item], cursor: null, hasMore: false })),
  get: vi.fn(async () => ({ connected: true, item })),
  states: vi.fn(async () => ({ connected: true, states: [] })),
  filters: vi.fn(async () => ({ connected: true, filters: [{ id: 'f-1', name: 'My queue' }] })),
  updateState: vi.fn(async () => ({ connected: true, item })),
  comments: {
    create: vi.fn(async () => ({ connected: true, comment: { id: 'c-1' } })),
  },
  liveSummaries: vi.fn(),
  matchUrl: () => null,
  mapping: {
    get: vi.fn(async () => ({ connected: true, defaultProjectPath: null, containers: [] })),
    set: vi.fn(async (input) => ({ connected: true, defaultProjectPath: input.defaultProjectPath, containers: [] })),
  },
  preferences: {
    get: vi.fn(async () => ({ sessionComments: false })),
    set: vi.fn(async ({ sessionComments }) => ({ sessionComments })),
  },
  sessionStatus: {
    post: vi.fn(async () => ({ connected: true, posted: true })),
    createRuntime: vi.fn(),
  },
});

const createApp = (entries) => {
  const app = express();
  registerTrackerRoutes(app, { registry: createTrackerRegistry(entries, { foreignIds: [] }) });
  // Stands in for the generic OpenCode proxy registered after these routes.
  app.use((_req, res) => res.status(599).end());
  return app;
};

describe('tracker routes', () => {
  let tracker;
  let app;

  beforeEach(() => {
    tracker = fakeTracker();
    app = createApp([{ descriptor: descriptorFor('fake', { filters: { people: true, priority: true, saved: true } }), load: async () => tracker }]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [42, '42'],
    [false, 'false'],
    [null, 'null'],
    [undefined, 'undefined'],
    [{ detail: '<unsafe>' }, '[object Object]'],
    ['<unsafe>&', '&lt;unsafe&gt;&amp;'],
  ])('stringifies and escapes OAuth error messages: %j', async (message, rendered) => {
    tracker.auth.completeAuthorization = vi.fn(async () => {
      throw { userError: true, message };
    });
    const response = await request(app).get('/api/tracker/fake/oauth/callback').expect(400);
    expect(response.text).toContain(`<p>${rendered}</p>`);
  });

  it('answers 500 for an error that carries a status and a code without being the route layer\'s own, as the legacy Linear routes do', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Linear's token failures carry both (`linear/oauth.js`); the upstream's status is not the client's to see.
    tracker.auth.start.mockRejectedValueOnce(Object.assign(new Error('Linear token request failed (401)'), { status: 401, code: 'LINEAR_TOKEN_FAILED' }));
    const upstream = await request(app).post('/api/tracker/fake/auth/start').send({ origin: 'web' }).expect(500);
    expect(upstream.body).toEqual({ error: 'Linear token request failed (401)' });
    expect(logged).toHaveBeenCalledTimes(1);
    tracker.auth.start.mockRejectedValueOnce(new TrackerRouteError(503, 'TRACKER_UNAVAILABLE', 'Not now'));
    await request(app).post('/api/tracker/fake/auth/start').send({ origin: 'web' }).expect(503, { error: 'Not now', code: 'TRACKER_UNAVAILABLE' });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('lists provider descriptors as plain JSON', async () => {
    const response = await request(app).get('/api/tracker/providers').expect(200);
    expect(response.body).toEqual({ providers: [descriptorFor('fake', { filters: { people: true, priority: true, saved: true } })] });
  });

  it('caps /providers for shipped readers while the current reader asks for every pattern', async () => {
    const patterns = Array.from({ length: 10 }, (_, index) => ({
      host: 'fake.test',
      path: `^/project${index}/([A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16})(?:/|$)`,
      origin: 'https://fake.test',
    }));
    const big = createApp([{ descriptor: { ...descriptorFor('fake'), urlPatterns: patterns }, load: async () => tracker }]);
    // A client capped at eight patterns still sees the tracker and a usable set.
    const shipped = await request(big).get('/api/tracker/providers').expect(200);
    expect(shipped.body.providers).toHaveLength(1);
    expect(shipped.body.providers[0].id).toBe('fake');
    expect(shipped.body.providers[0].urlPatterns).toEqual(patterns.slice(0, 8));
    const current = await request(big).get('/api/tracker/providers?patterns=full').expect(200);
    expect(current.body.providers[0].urlPatterns).toEqual(patterns);
  });

  it('answers 404 UNKNOWN_TRACKER for an unknown provider on every route', async () => {
    const calls = [
      request(app).get('/api/tracker/nope/auth/status'),
      request(app).post('/api/tracker/nope/auth/start').send({}),
      request(app).post('/api/tracker/nope/auth/activate').send({ accountId: 'known' }),
      request(app).delete('/api/tracker/nope/auth'),
      request(app).get('/api/tracker/nope/items/list'),
      request(app).get('/api/tracker/nope/items/get?id=ENG-12'),
      request(app).post('/api/tracker/nope/items/update').send({ id: 'ENG-12', stateId: 's' }),
      request(app).get('/api/tracker/nope/states?containerId=t'),
      request(app).get('/api/tracker/nope/filters'),
      request(app).get('/api/tracker/nope/mapping'),
      request(app).put('/api/tracker/nope/mapping').send({}),
      request(app).get('/api/tracker/nope/preferences'),
      request(app).put('/api/tracker/nope/preferences').send({ sessionComments: true }),
      request(app).post('/api/tracker/nope/session-status').send({ kind: 'started', sessionId: 's' }),
      request(app).post('/api/tracker/nope/comments').send({ identifier: 'ENG-12', body: 'Fixed' }),
    ];
    for (const response of await Promise.all(calls)) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('UNKNOWN_TRACKER');
    }
  });

  it('keeps unregistered tracker paths away from the OpenCode proxy', async () => {
    const response = await request(app).get('/api/tracker/fake/whatever').expect(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });

  it('serves auth status, start, activate and disconnect', async () => {
    expect((await request(app).get('/api/tracker/fake/auth/status').expect(200)).body).toEqual({ connected: true, account: null, accounts: [] });

    const start = await request(app).post('/api/tracker/fake/auth/start').send({ origin: 'desktop' }).expect(200);
    expect(start.body).toEqual({ authorizationUrl: 'https://fake.test/authorize', expiresIn: 600 });
    expect(tracker.auth.start).toHaveBeenCalledWith(expect.objectContaining({ origin: 'desktop' }));
    await request(app).post('/api/tracker/fake/auth/start').send({ origin: 'elsewhere' }).expect(200);
    expect(tracker.auth.start).toHaveBeenLastCalledWith(expect.objectContaining({ origin: 'web' }));

    await request(app).post('/api/tracker/fake/auth/activate').send({}).expect(400);
    const missing = await request(app).post('/api/tracker/fake/auth/activate').send({ accountId: 'other' }).expect(404);
    expect(missing.body.code).toBe('ACCOUNT_NOT_FOUND');
    await request(app).post('/api/tracker/fake/auth/activate').send({ accountId: 'known' }).expect(200);

    expect((await request(app).delete('/api/tracker/fake/auth').expect(200)).body).toEqual({ removed: true });
  });

  it('turns a provider user error into 400 and anything else into 500', async () => {
    tracker.auth.start.mockRejectedValueOnce(Object.assign(new Error('Client id missing'), { userError: true }));
    const user = await request(app).post('/api/tracker/fake/auth/start').send({}).expect(400);
    expect(user.body).toEqual({ error: 'Client id missing', code: 'INVALID' });

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tracker.get.mockRejectedValueOnce(new Error('upstream down'));
    const failure = await request(app).get('/api/tracker/fake/items/get?id=ENG-12').expect(500);
    expect(failure.body.error).toBe('upstream down');
  });

  it('lists items with defaults and checks filters against the descriptor', async () => {
    await request(app).get('/api/tracker/fake/items/list').expect(200);
    expect(tracker.list).toHaveBeenLastCalledWith({
      query: undefined, cursor: undefined, state: 'open', people: 'any', priority: 'all', containerId: null, savedFilter: null, account: null,
    });

    await request(app)
      .get('/api/tracker/fake/items/list')
      .query({ query: 'login', cursor: 'c1', state: 'inReview', people: 'me', priority: 'high', containerId: 'team-1', savedFilter: 'f-1' })
      .expect(200);
    expect(tracker.list).toHaveBeenLastCalledWith({
      query: 'login', cursor: 'c1', state: 'inReview', people: 'me', priority: 'high', containerId: 'team-1', savedFilter: 'f-1', account: null,
    });

    // The provider's saved-filter id is opaque: the route keeps its surrounding whitespace.
    await request(app).get('/api/tracker/fake/items/list?savedFilter=%20f-1%20').expect(200);
    expect(tracker.list).toHaveBeenLastCalledWith(expect.objectContaining({ savedFilter: ' f-1 ' }));

    for (const query of [{ state: 'started' }, { people: 'someone' }, { priority: 'p1' }]) {
      const response = await request(app).get('/api/tracker/fake/items/list').query(query).expect(400);
      expect(response.body.code).toBe('INVALID');
    }
  });

  it('refuses filters the tracker does not have', async () => {
    const plain = createApp([{
      descriptor: descriptorFor('plain', { filters: { people: false, priority: false, saved: false } }),
      load: async () => tracker,
    }]);
    await request(plain).get('/api/tracker/plain/items/list').expect(200);
    await request(plain).get('/api/tracker/plain/items/list?people=me').expect(400);
    await request(plain).get('/api/tracker/plain/items/list?priority=high').expect(400);
    await request(plain).get('/api/tracker/plain/items/list?savedFilter=f-1').expect(400);
    expect((await request(plain).get('/api/tracker/plain/filters').expect(404)).body.code).toBe('UNSUPPORTED');
  });

  it('reads the saved filters the tracker declares, and refuses the route when it declares none', async () => {
    expect((await request(app).get('/api/tracker/fake/filters').expect(200)).body).toEqual({ connected: true, filters: [{ id: 'f-1', name: 'My queue' }] });
    expect(tracker.filters).toHaveBeenCalledTimes(1);
    tracker.filters.mockResolvedValueOnce({ connected: false });
    expect((await request(app).get('/api/tracker/fake/filters').expect(200)).body).toEqual({ connected: false });
  });

  it('carries the expected account to saved filters and scoped lists, and bounds it', async () => {
    await request(app).get('/api/tracker/fake/filters?account=u-1').expect(200);
    expect(tracker.filters).toHaveBeenLastCalledWith({ account: 'u-1' });
    await request(app).get('/api/tracker/fake/items/list?savedFilter=f-1&account=u-1').expect(200);
    expect(tracker.list).toHaveBeenLastCalledWith(expect.objectContaining({ savedFilter: 'f-1', account: 'u-1' }));
    await request(app).get(`/api/tracker/fake/filters?account=${'a'.repeat(2_306)}`).expect(400);
    await request(app).get(`/api/tracker/fake/items/list?savedFilter=f-1&account=${'a'.repeat(2_306)}`).expect(400);
  });

  it('answers 200 { connected: false } when disconnected', async () => {
    tracker.list.mockResolvedValueOnce({ connected: false });
    tracker.get.mockResolvedValueOnce({ connected: false });
    tracker.states.mockResolvedValueOnce({ connected: false });
    tracker.filters.mockResolvedValueOnce({ connected: false });
    tracker.updateState.mockResolvedValueOnce({ connected: false });
    tracker.mapping.get.mockResolvedValueOnce({ connected: false });
    tracker.mapping.set.mockResolvedValueOnce({ connected: false });
    tracker.sessionStatus.post.mockResolvedValueOnce({ connected: false });
    tracker.auth.status.mockResolvedValueOnce({ connected: false });
    const responses = await Promise.all([
      request(app).get('/api/tracker/fake/auth/status'),
      request(app).get('/api/tracker/fake/items/list'),
      request(app).get('/api/tracker/fake/items/get?id=ENG-12'),
      request(app).get('/api/tracker/fake/states?containerId=team-1'),
      request(app).get('/api/tracker/fake/filters'),
      request(app).post('/api/tracker/fake/items/update').send({ id: 'ENG-12', stateId: 's-1' }),
      request(app).get('/api/tracker/fake/mapping'),
      request(app).put('/api/tracker/fake/mapping').send({ defaultProjectPath: '/p' }),
      request(app).post('/api/tracker/fake/session-status').send({ kind: 'completed', sessionId: 's' }),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ connected: false });
    }
  });

  it('gets, reads states for and updates an item', async () => {
    await request(app).get('/api/tracker/fake/items/get').expect(400);
    await request(app).get('/api/tracker/fake/items/get?id=ENG-12').expect(200);
    expect(tracker.get).toHaveBeenCalledWith('ENG-12');

    await request(app).get('/api/tracker/fake/states').expect(400);
    await request(app).get('/api/tracker/fake/states?containerId=team-1').expect(200);
    expect(tracker.states).toHaveBeenCalledWith('team-1');

    await request(app).post('/api/tracker/fake/items/update').send({ id: 'ENG-12' }).expect(400);
    await request(app).post('/api/tracker/fake/items/update').send({ stateId: 's-1' }).expect(400);
    const updated = await request(app).post('/api/tracker/fake/items/update').send({ id: 'ENG-12', stateId: 's-1' }).expect(200);
    expect(updated.body).toEqual({ connected: true, item });
    expect(tracker.updateState).toHaveBeenCalledWith({ id: 'ENG-12', stateId: 's-1' });
  });

  it('posts an item comment through the tracker that declares the capability', async () => {
    const commented = createApp([{ descriptor: descriptorFor('commented', { comments: true }), load: async () => tracker }]);
    const posted = await request(commented).post('/api/tracker/commented/comments').send({ identifier: ' ENG-12 ', body: ' Fixed ' }).expect(200);
    expect(posted.body).toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(tracker.comments.create).toHaveBeenCalledWith({ identifier: 'ENG-12', body: ' Fixed ', account: null });
    const indented = 'Open the block:\n\n    const answer = 42;\n';
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'ENG-12', body: indented }).expect(200);
    expect(tracker.comments.create).toHaveBeenLastCalledWith({ identifier: 'ENG-12', body: indented, account: null });
    await request(commented).post('/api/tracker/commented/comments').send({ body: 'Fixed' }).expect(400);
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'ENG-12', body: '   ' }).expect(400);
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'x'.repeat(129), body: 'Fixed' }).expect(400);
    expect(tracker.comments.create).toHaveBeenCalledTimes(2);
  });

  it('carries the writing account to the tracker and bounds it', async () => {
    const commented = createApp([{ descriptor: descriptorFor('commented', { comments: true }), load: async () => tracker }]);
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'ENG-12', body: 'Fixed', account: ' u-1 ' }).expect(200);
    expect(tracker.comments.create).toHaveBeenCalledWith({ identifier: 'ENG-12', body: 'Fixed', account: ' u-1 ' });
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'ENG-12', body: 'Fixed', account: 'u-1', instance: 'https://b.example.com' }).expect(200);
    expect(tracker.comments.create).toHaveBeenLastCalledWith({ identifier: 'ENG-12', body: 'Fixed', account: 'u-1', instance: 'https://b.example.com' });
    await request(commented).post('/api/tracker/commented/comments').send({ identifier: 'ENG-12', body: 'Fixed', account: 'x'.repeat(2_306) }).expect(400);
    expect(tracker.comments.create).toHaveBeenCalledTimes(2);
  });

  it('reads and writes mapping, preferences and session status', async () => {
    await request(app).get('/api/tracker/fake/mapping').expect(200);
    await request(app).put('/api/tracker/fake/mapping').send([1]).expect(400);
    await request(app)
      .put('/api/tracker/fake/mapping')
      .send({ defaultProjectPath: '/p', containerProjectPaths: { 'team-1': '/q' } })
      .expect(200);
    expect(tracker.mapping.set).toHaveBeenLastCalledWith({ defaultProjectPath: '/p', containerProjectPaths: { 'team-1': '/q' } });

    expect((await request(app).get('/api/tracker/fake/preferences').expect(200)).body).toEqual({ sessionComments: false });
    await request(app).put('/api/tracker/fake/preferences').send({ sessionComments: 'yes' }).expect(400);
    expect((await request(app).put('/api/tracker/fake/preferences').send({ sessionComments: true }).expect(200)).body).toEqual({ sessionComments: true });

    await request(app).post('/api/tracker/fake/session-status').send({ kind: 'other', sessionId: 's' }).expect(400);
    await request(app).post('/api/tracker/fake/session-status').send({ kind: 'started' }).expect(400);
    await request(app)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'started', sessionId: 's', identifier: 'ENG-12', sessionOrigin: 'https://chamber.example.com' })
      .expect(200);
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({
      kind: 'started', sessionId: 's', identifier: 'ENG-12', sessionOrigin: 'https://chamber.example.com',
    });
    await request(app).post('/api/tracker/fake/session-status').send({ kind: 'completed', sessionId: 's' }).expect(200);
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({ kind: 'completed', sessionId: 's' });
  });

  it('falls back to the server public origin when a started post carries a local or missing origin', async () => {
    const resolvePublicSessionOrigin = vi.fn(async () => 'https://demo.trycloudflare.com');
    const fallbackApp = express();
    registerTrackerRoutes(fallbackApp, {
      registry: createTrackerRegistry([{ descriptor: descriptorFor('fake'), load: async () => tracker }], { foreignIds: [] }),
      resolvePublicSessionOrigin,
    });

    await request(fallbackApp)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'started', sessionId: 's1', identifier: 'ENG-12', sessionOrigin: 'http://127.0.0.1:3001' })
      .expect(200);
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({
      kind: 'started', sessionId: 's1', identifier: 'ENG-12', sessionOrigin: 'https://demo.trycloudflare.com',
    });

    await request(fallbackApp)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'started', sessionId: 's2', identifier: 'ENG-12' })
      .expect(200);
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({
      kind: 'started', sessionId: 's2', identifier: 'ENG-12', sessionOrigin: 'https://demo.trycloudflare.com',
    });

    resolvePublicSessionOrigin.mockClear();
    await request(fallbackApp)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'started', sessionId: 's3', identifier: 'ENG-12', sessionOrigin: 'https://chamber.example.com' })
      .expect(200);
    expect(resolvePublicSessionOrigin).not.toHaveBeenCalled();
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({
      kind: 'started', sessionId: 's3', identifier: 'ENG-12', sessionOrigin: 'https://chamber.example.com',
    });

    resolvePublicSessionOrigin.mockResolvedValueOnce('http://127.0.0.1:3902');
    await request(fallbackApp)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'started', sessionId: 's4', identifier: 'ENG-12', sessionOrigin: 'http://127.0.0.1:3001' })
      .expect(200);
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({
      kind: 'started', sessionId: 's4', identifier: 'ENG-12', sessionOrigin: 'http://127.0.0.1:3001',
    });

    resolvePublicSessionOrigin.mockClear();
    await request(fallbackApp)
      .post('/api/tracker/fake/session-status')
      .send({ kind: 'completed', sessionId: 's1' })
      .expect(200);
    expect(resolvePublicSessionOrigin).not.toHaveBeenCalled();
    expect(tracker.sessionStatus.post).toHaveBeenLastCalledWith({ kind: 'completed', sessionId: 's1' });
  });

  it('resolves the server public origin from env, active tunnel, and settings in order while refusing private hosts', async () => {
    const readSettings = vi.fn(async () => ({ publicOrigin: 'https://settings.example.com' }));

    const fromEnv = createServerPublicOriginResolver({
      env: { OPENCHAMBER_PUBLIC_ORIGIN: 'https://env.example.com' },
      getActiveTunnel: () => ({ url: 'https://tunnel.trycloudflare.com', provider: 'cloudflare', mode: 'quick' }),
      readSettings,
    });
    expect(await fromEnv()).toBe('https://env.example.com');
    expect(readSettings).not.toHaveBeenCalled();

    const fromTunnel = createServerPublicOriginResolver({
      env: { OPENCHAMBER_PUBLIC_ORIGIN: 'http://127.0.0.1:3001' },
      getActiveTunnel: () => ({ url: 'https://tunnel.trycloudflare.com/', provider: 'cloudflare', mode: 'quick' }),
      readSettings,
    });
    expect(await fromTunnel()).toBe('https://tunnel.trycloudflare.com');
    expect(readSettings).not.toHaveBeenCalled();

    const fromSettings = createServerPublicOriginResolver({
      env: {},
      getActiveTunnel: () => null,
      readSettings,
    });
    expect(await fromSettings()).toBe('https://settings.example.com');
    expect(readSettings).toHaveBeenCalledTimes(1);

    const onlyPrivate = createServerPublicOriginResolver({
      env: { OPENCHAMBER_PUBLIC_ORIGIN: 'http://localhost:3000' },
      getActiveTunnel: () => ({ url: 'http://192.168.1.20:3001', provider: 'cloudflare', mode: 'quick' }),
      readSettings: async () => ({ publicOrigin: 'http://127.0.0.1:3001' }),
    });
    expect(await onlyPrivate()).toBeNull();
  });

  describe('with a Tailscale tunnel', () => {
    const TS_ORIGIN = 'https://box.tail1234.ts.net:8443';
    const postStarted = async ({ mode, sessionOrigin, env = {}, publicOrigin }) => {
      const getActiveTunnel = () => ({ url: TS_ORIGIN, provider: 'tailscale', mode });
      const tunnelApp = express();
      registerTrackerRoutes(tunnelApp, {
        registry: createTrackerRegistry([{ descriptor: descriptorFor('fake'), load: async () => tracker }], { foreignIds: [] }),
        resolvePublicSessionOrigin: createServerPublicOriginResolver({ env, getActiveTunnel, readSettings: async () => ({ publicOrigin }) }),
        getActiveTunnel,
      });
      await request(tunnelApp)
        .post('/api/tracker/fake/session-status')
        .send({ kind: 'started', sessionId: 's', identifier: 'ENG-12', sessionOrigin })
        .expect(200);
      return tracker.sessionStatus.post.mock.lastCall[0].sessionOrigin;
    };

    it.each([
      ['a loopback client', 'http://127.0.0.1:3001', 'http://127.0.0.1:3001'],
      ['a client without an origin', undefined, undefined],
      ['a client on the Serve address', TS_ORIGIN, undefined],
    ])('never hands the tracker a Serve address for %s', async (_label, sessionOrigin, expected) => {
      expect(await postStarted({ mode: 'serve', sessionOrigin })).toBe(expected);
      expect(await postStarted({ mode: 'serve', sessionOrigin, publicOrigin: TS_ORIGIN })).toBe(expected);
      expect(await postStarted({ mode: 'serve', sessionOrigin, publicOrigin: 'https://settings.example.com' })).toBe('https://settings.example.com');
      expect(await postStarted({ mode: 'serve', sessionOrigin, env: { OPENCHAMBER_PUBLIC_ORIGIN: 'https://env.example.com' } })).toBe('https://env.example.com');
    });

    it.each([['http://127.0.0.1:3001'], [undefined], [TS_ORIGIN]])('links to the Funnel address when the client sends %s', async (sessionOrigin) => {
      expect(await postStarted({ mode: 'funnel', sessionOrigin })).toBe(TS_ORIGIN);
    });
  });

  it('leaves non-string mapping paths for the provider to sanitize', async () => {
    const input = {
      defaultProjectPath: { path: '/repo', length: 5_000 },
      containerProjectPaths: { 'team-1': 42, 'team-2': false, 'team-3': { path: '/nested' }, constructor: '/constructor' },
    };
    await request(app).put('/api/tracker/fake/mapping').send(input).expect(200);
    expect(tracker.mapping.set).toHaveBeenLastCalledWith(input);
  });

  it('preserves unchecked provider error messages', async () => {
    const message = { detail: 'Invalid account' };
    tracker.auth.start.mockRejectedValueOnce({ code: 'INVALID', message });
    await request(app).post('/api/tracker/fake/auth/start').send({}).expect(400, { error: message, code: 'INVALID' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    tracker.auth.start.mockRejectedValueOnce({ message });
    await request(app).post('/api/tracker/fake/auth/start').send({}).expect(500, { error: message });
  });

  it('answers 404 UNSUPPORTED for actions the capabilities leave out', async () => {
    const bare = {
      ...fakeTracker(),
      mapping: undefined,
      preferences: undefined,
      sessionStatus: undefined,
      comments: undefined,
      filters: undefined,
    };
    const limited = createApp([
      {
        descriptor: descriptorFor('limited', { multipleAccounts: false, stateUpdate: false, projectMapping: false, sessionComments: false }),
        load: async () => tracker,
      },
      // Capabilities claim more than the implementation carries.
      { descriptor: descriptorFor('bare', { comments: true }), load: async () => bare },
      { descriptor: descriptorFor('bare-saved', { filters: { people: false, priority: false, saved: true } }), load: async () => bare },
    ]);
    const calls = [
      request(limited).post('/api/tracker/limited/auth/activate').send({ accountId: 'known' }),
      request(limited).post('/api/tracker/limited/items/update').send({ id: 'ENG-12', stateId: 's' }),
      request(limited).get('/api/tracker/limited/states?containerId=t'),
      request(limited).get('/api/tracker/limited/filters'),
      request(limited).get('/api/tracker/limited/mapping'),
      request(limited).put('/api/tracker/limited/mapping').send({}),
      request(limited).get('/api/tracker/limited/preferences'),
      request(limited).put('/api/tracker/limited/preferences').send({ sessionComments: true }),
      request(limited).post('/api/tracker/limited/session-status').send({ kind: 'started', sessionId: 's' }),
      request(limited).post('/api/tracker/limited/comments').send({ identifier: 'ENG-12', body: 'Fixed' }),
      request(limited).get('/api/tracker/bare/mapping'),
      request(limited).get('/api/tracker/bare/preferences'),
      request(limited).get('/api/tracker/bare-saved/filters'),
      request(limited).post('/api/tracker/bare/session-status').send({ kind: 'started', sessionId: 's' }),
      request(limited).post('/api/tracker/bare/comments').send({ identifier: 'ENG-12', body: 'Fixed' }),
    ];
    for (const response of await Promise.all(calls)) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('UNSUPPORTED');
    }
    expect(tracker.updateState).not.toHaveBeenCalled();
    expect(tracker.mapping.set).not.toHaveBeenCalled();
  });

  it('caps JSON bodies at 16kb', async () => {
    const big = 'x'.repeat(17 * 1024);
    await request(app).post('/api/tracker/fake/items/update').send({ id: 'ENG-12', stateId: big }).expect(413);
    await request(app).put('/api/tracker/fake/mapping').send({ defaultProjectPath: big }).expect(413);
    await request(app).post('/api/tracker/fake/session-status').send({ kind: 'started', sessionId: big }).expect(413);
    expect(tracker.updateState).not.toHaveBeenCalled();
    await request(app).post('/api/tracker/fake/items/update').send({ id: 'ENG-12', stateId: 'x'.repeat(8 * 1024) }).expect(200);
  });
});

describe('tracker routes over the built-in Linear tracker', () => {
  let dataDir;
  let previousDataDir;

  beforeEach(() => {
    previousDataDir = process.env.OPENCHAMBER_DATA_DIR;
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-tracker-routes-'));
    process.env.OPENCHAMBER_DATA_DIR = dataDir;
  });

  afterEach(() => {
    if (previousDataDir === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
    else process.env.OPENCHAMBER_DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('answers disconnected without a stored Linear workspace', async () => {
    const app = express();
    registerTrackerRoutes(app, { registry: createTrackerRegistry() });
    const providers = await request(app).get('/api/tracker/providers').expect(200);
    expect(providers.body.providers.map((descriptor) => descriptor.id)).toEqual(['linear']);
    expect((await request(app).get('/api/tracker/linear/items/list').expect(200)).body).toEqual({ connected: false });
    expect((await request(app).get('/api/tracker/linear/items/get?id=ENG-12').expect(200)).body).toEqual({ connected: false });
    expect((await request(app).get('/api/tracker/linear/mapping').expect(200)).body).toEqual({ connected: false });
    expect((await request(app).get('/api/tracker/linear/preferences').expect(200)).body).toEqual({ sessionComments: false });
    expect((await request(app).post('/api/tracker/linear/auth/activate').send({ accountId: 'org-1' }).expect(404)).body.code).toBe('ACCOUNT_NOT_FOUND');
  });
});

describe('tracker routes over an extension tracker', () => {
  const view = { instance: 'https://yt.example.com', accounts: [{ id: 'u-1', login: 'mona', connectedAt: 1, status: 'valid', method: 'token' }], activeAccountId: 'u-1', hasClient: false };
  const extensionTracker = () => ({
    ...fakeTracker(),
    auth: {
      ...fakeTracker().auth,
      connectToken: vi.fn(async () => view),
      setOAuthClient: vi.fn(async () => ({ ...view, hasClient: true })),
      completeAuthorization: vi.fn(async () => view),
      cancel: vi.fn(() => ({ cancelled: true })),
    },
  });
  /** An extension tracker attaches to a running registry; it is never a built-in entry. */
  const createExtensionApp = (descriptor, implementation) => {
    const registry = createTrackerRegistry([], { foreignIds: [] });
    registry.attachExtension({ descriptor, load: async () => implementation });
    const extensionApp = express();
    registerTrackerRoutes(extensionApp, { registry });
    extensionApp.use((_req, res) => res.status(599).end());
    return extensionApp;
  };
  let tracker;
  let app;

  beforeEach(() => {
    tracker = extensionTracker();
    app = createExtensionApp({ ...descriptorFor('ext-yt'), authMethods: ['oauth', 'token'] }, tracker);
  });

  it('hands the request origin to status and start, so the card learns where the sign-in returns', async () => {
    await request(app).get('/api/tracker/ext-yt/auth/status').set('Host', 'app.example.com').expect(200);
    expect(tracker.auth.status).toHaveBeenCalledWith({ origin: 'http://app.example.com' });
    await request(app).post('/api/tracker/ext-yt/auth/start').set('Host', 'app.example.com').send({ origin: 'desktop', instance: 'https://yt.example.com' }).expect(200);
    expect(tracker.auth.start).toHaveBeenCalledWith({ origin: 'desktop', callbackOrigin: 'http://app.example.com', instance: 'https://yt.example.com' });
  });

  it('a reconnect names its account on start and token, and Cancel withdraws the named sign-in', async () => {
    await request(app).post('/api/tracker/ext-yt/auth/start').set('Host', 'app.example.com').send({ origin: 'web', accountId: ' u-1 ' }).expect(200);
    expect(tracker.auth.start).toHaveBeenCalledWith({ origin: 'web', callbackOrigin: 'http://app.example.com', instance: undefined, accountId: 'u-1' });
    await request(app).post('/api/tracker/ext-yt/auth/token').send({ token: 'secret', accountId: 'u-1' }).expect(200);
    expect(tracker.auth.connectToken).toHaveBeenCalledWith({ instance: undefined, token: 'secret', username: undefined, accountId: 'u-1' });
    expect((await request(app).post('/api/tracker/ext-yt/auth/cancel').send({ attempt: 'a-1' }).expect(200)).body).toEqual({ cancelled: true });
    expect(tracker.auth.cancel).toHaveBeenCalledWith({ attempt: 'a-1' });
    expect((await request(app).post('/api/tracker/ext-yt/auth/cancel').send({}).expect(400)).body.code).toBe('INVALID');
  });

  it('connects a token and saves the OAuth client through the implementation, and answers its own status and code on failure', async () => {
    const connected = await request(app).post('/api/tracker/ext-yt/auth/token').send({ token: 'secret', instance: ' https://yt.example.com ', username: '' }).expect(200);
    expect(connected.body).toEqual(view);
    expect(tracker.auth.connectToken).toHaveBeenCalledWith({ instance: 'https://yt.example.com', token: 'secret', username: undefined });
    tracker.auth.connectToken.mockRejectedValueOnce(new TrackerRouteError(401, 'TOKEN_REFUSED', 'YouTrack refused this credential.'));
    const refused = await request(app).post('/api/tracker/ext-yt/auth/token').send({ token: 'bad' }).expect(401);
    expect(refused.body).toEqual({ error: 'YouTrack refused this credential.', code: 'TOKEN_REFUSED' });

    const client = await request(app).put('/api/tracker/ext-yt/auth/oauth-client').send({ clientId: 'c-1', clientSecret: 's' }).expect(200);
    expect(client.body.hasClient).toBe(true);
    expect(tracker.auth.setOAuthClient).toHaveBeenCalledWith({ instance: undefined, clientId: 'c-1', clientSecret: 's' });
  });

  it('refuses an over-long token, username, address, client or mapping path before the implementation is asked', async () => {
    const long = (length) => 'x'.repeat(length);
    const cases = [
      ['post', '/api/tracker/ext-yt/auth/token', { token: long(4_097) }, 'token'],
      ['post', '/api/tracker/ext-yt/auth/token', { token: 't', username: long(257) }, 'username'],
      ['post', '/api/tracker/ext-yt/auth/token', { token: 't', instance: `https://${long(2_048)}.example.com` }, 'instance'],
      ['post', '/api/tracker/ext-yt/auth/start', { instance: `https://${long(2_048)}.example.com` }, 'instance'],
      ['post', '/api/tracker/ext-yt/auth/start', { accountId: long(2_306) }, 'accountId'],
      ['post', '/api/tracker/ext-yt/auth/token', { token: 't', accountId: long(2_306) }, 'accountId'],
      ['put', '/api/tracker/ext-yt/auth/oauth-client', { clientId: long(513) }, 'clientId'],
      ['put', '/api/tracker/ext-yt/auth/oauth-client', { clientId: 'c', clientSecret: long(4_097) }, 'clientSecret'],
      ['put', '/api/tracker/ext-yt/mapping', { defaultProjectPath: `/${long(4_096)}` }, 'defaultProjectPath'],
      ['put', '/api/tracker/ext-yt/mapping', { containerProjectPaths: { [long(257)]: '/repo' } }, 'container id'],
      ['put', '/api/tracker/ext-yt/mapping', { containerProjectPaths: { 'p-1': `/${long(4_096)}` } }, 'project path'],
      ['put', '/api/tracker/ext-yt/mapping', { containerProjectPaths: 'nope' }, 'containerProjectPaths'],
      ['post', '/api/tracker/ext-yt/session-status', { kind: 'started', sessionId: 'ses_1', identifier: long(129) }, 'identifier'],
    ];
    for (const [method, route, body, field] of cases) {
      const response = await request(app)[method](route).send(body).expect(400);
      expect(response.body.code, field).toBe('INVALID');
      expect(response.body.error, field).toContain(field);
    }
    expect(tracker.auth.connectToken).not.toHaveBeenCalled();
    expect(tracker.auth.start).not.toHaveBeenCalled();
    expect(tracker.auth.setOAuthClient).not.toHaveBeenCalled();
    expect(tracker.mapping.set).not.toHaveBeenCalled();
    expect(tracker.sessionStatus.post).not.toHaveBeenCalled();
    // At the bound, the value goes through.
    await request(app).post('/api/tracker/ext-yt/auth/token').send({ token: long(4_096) }).expect(200);
    expect(tracker.auth.connectToken).toHaveBeenCalledWith({ instance: undefined, token: long(4_096), username: undefined });
  });

  it('answers 404 UNSUPPORTED for a way in the tracker does not offer', async () => {
    const oauthOnly = createExtensionApp({ ...descriptorFor('ext-yt'), authMethods: ['oauth'] }, tracker);
    await request(oauthOnly).post('/api/tracker/ext-yt/auth/token').send({ token: 'x' }).expect(404, { error: 'This tracker does not support this action', code: 'UNSUPPORTED' });
    const builtIn = createApp([{ descriptor: descriptorFor('linear-like'), load: async () => fakeTracker() }]);
    await request(builtIn).put('/api/tracker/linear-like/auth/oauth-client').send({ clientId: 'c' }).expect(404);
    await request(builtIn).get('/api/tracker/linear-like/oauth/callback?code=1&state=2').expect(404);
  });

  it('finishes the browser sign-in on a public page and says what went wrong', async () => {
    const done = await request(app).get('/api/tracker/ext-yt/oauth/callback?code=code-1&state=st').expect(200);
    expect(done.type).toBe('text/html');
    expect(done.text).toContain('Connected');
    expect(tracker.auth.completeAuthorization).toHaveBeenCalledWith({ code: 'code-1', state: 'st', error: '', errorDescription: '' });
    tracker.auth.completeAuthorization.mockRejectedValueOnce(new TrackerRouteError(400, 'STATE_MISMATCH', 'Authorization state was missing or expired.'));
    const failed = await request(app).get('/api/tracker/ext-yt/oauth/callback?code=x&state=y').expect(400);
    expect(failed.text).toContain('Authorization state was missing or expired.');
    tracker.auth.completeAuthorization.mockRejectedValueOnce(new Error('boom'));
    const broken = await request(app).get('/api/tracker/ext-yt/oauth/callback?code=x&state=y').expect(500);
    expect(broken.text).not.toContain('boom');
    expect(broken.text).toContain('The authorization callback failed.');
    await request(app).get('/api/tracker/nope/oauth/callback?code=1&state=2').expect(404);
  });
});
