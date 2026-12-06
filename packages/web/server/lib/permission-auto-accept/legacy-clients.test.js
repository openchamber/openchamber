import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createPermissionAutoAcceptRuntime } from './runtime.js';
import { createSessionIndex } from '../session-index/index.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';

const notFound = (id) => Object.assign(new Error(`session ${id} was not found`), { _tag: 'SessionNotFoundError' });

/** A server with OpenCode's sessions behind it, as an app older than the server reaches it. */
const createServer = async ({ sessions = {}, listFails = false, allowedModes = null, storedModes = {} } = {}) => {
  const list = { fails: listFails };
  const records = new Map(Object.entries(sessions).map(([id, metadata]) => [id, { id, title: id, location: { directory: '/repo' }, metadata }]));
  const sessionIndex = createSessionIndex({
    listPage: async () => {
      if (list.fails) throw new Error('OpenCode is not reachable');
      return { data: [...records.values()], next: null };
    },
    getSession: async (id) => records.get(id) ?? null,
    readArchiveOverlay: async () => null,
    refreshDelayMs: 60_000,
  });
  await sessionIndex.rebuild();
  const handlers = [];
  const hub = { subscribeEvent(handler) { handlers.push(handler); return () => {}; }, subscribeStatus: () => () => {} };
  const broadcast = vi.fn();
  const runtime = createPermissionAutoAcceptRuntime({
    globalEventHub: hub,
    buildOpenCodeUrl: () => 'http://opencode.test/',
    getOpenCodeAuthHeaders: () => ({}),
    readSettingsFromDiskMigrated: async () => ({ permissionAutoAccept: { sessions: storedModes, revision: 1 } }),
    persistSettings: async () => {},
    readSession: async (id) => ({ parentID: null, metadata: records.get(id)?.metadata }),
    updateMetadata: async (id, decide) => {
      const record = records.get(id);
      if (!record) throw notFound(id);
      const patch = decide(record.metadata);
      if (patch) record.metadata = mergeMetadataPatch(record.metadata, patch);
    },
    legacyClients: { sessionIndex, broadcast, announceRetryMs: 1, allowedModes: () => allowedModes },
  });
  runtime.start();
  const app = express();
  runtime.registerLegacyRoutes(app);
  const emit = (event) => { for (const handler of handlers) handler(event); };
  const wire = (type, data, extra = {}) => emit({ payload: { type, data }, directory: '/repo', spaceId: null, translated: () => [], ...extra });
  const setElsewhere = (id, mode) => {
    records.get(id).metadata = { permissions: { mode } };
    wire('session.metadata.updated', { sessionID: id });
  };
  const listRecovers = async () => {
    list.fails = false;
    await sessionIndex.rebuild();
  };
  return { app, records, broadcast, wire, setElsewhere, listRecovers };
};

const modeOf = (records, id) => records.get(id).metadata?.permissions?.mode;

describe('an app older than the server', () => {
  it('changes a session mode through the old route and gets every mode back', async () => {
    const { app, records } = await createServer({ sessions: { a: {}, b: { permissions: { mode: 'auto' } } } });

    const response = await request(app).put('/api/permission-auto-accept/sessions/a').send({ mode: 'safety', enabled: true, directory: '/repo' });

    expect(response.status).toBe(200);
    expect(modeOf(records, 'a')).toBe('safety');
    expect(response.body.modes).toEqual({ a: 'safety', b: 'auto' });
    expect(response.body.sessions).toEqual({ a: true, b: true });
  });

  it('answers a mode still stored in settings for a session without one of its own', async () => {
    const { app } = await createServer({
      sessions: { old: {}, newer: { permissions: { mode: 'ask' } }, plain: {} },
      storedModes: { old: 'auto', newer: 'auto', gone: 'safety' },
    });

    const response = await request(app).get('/api/permission-auto-accept');

    expect(response.body.modes).toEqual({ old: 'auto', newer: 'ask' });
    expect(response.body.sessions).toEqual({ old: true, newer: false });
  });

  it('switches a session back to Ask and takes the on/off body of an older app', async () => {
    const { app, records } = await createServer({ sessions: { a: { permissions: { mode: 'auto' } } } });

    const asked = await request(app).put('/api/permission-auto-accept/sessions/a').send({ mode: 'ask', enabled: false });
    expect(asked.body.modes).toEqual({ a: 'ask' });
    expect(asked.body.sessions).toEqual({ a: false });
    expect(modeOf(records, 'a')).toBe('ask');

    await request(app).put('/api/permission-auto-accept/sessions/a').send({ enabled: true });
    expect(modeOf(records, 'a')).toBe('auto');
  });

  it('shows a mode the administrator does not allow as Ask, the way the session runs', async () => {
    const { app, records } = await createServer({ sessions: { a: {}, b: { permissions: { mode: 'auto' } }, c: { permissions: { mode: 'safety' } } }, allowedModes: ['ask', 'safety'] });

    const response = await request(app).put('/api/permission-auto-accept/sessions/a').send({ mode: 'auto' });

    expect(modeOf(records, 'a')).toBe('auto');
    expect(response.body.modes).toEqual({ a: 'ask', b: 'ask', c: 'safety' });
    expect((await request(app).get('/api/permission-auto-accept')).body.modes).toEqual({ a: 'ask', b: 'ask', c: 'safety' });
  });

  it('refuses a mode it does not know and a session that does not exist', async () => {
    const { app, records } = await createServer({ sessions: { a: {} } });

    expect((await request(app).put('/api/permission-auto-accept/sessions/a').send({ mode: 'always' })).status).toBe(400);
    expect((await request(app).put('/api/permission-auto-accept/sessions/gone').send({ mode: 'auto' })).status).toBe(404);
    expect(modeOf(records, 'a')).toBeUndefined();
  });

  it('reads the modes of every session, each answer newer than the last', async () => {
    const { app } = await createServer({ sessions: { a: { permissions: { mode: 'safety' } }, b: {}, c: { permissions: { mode: 'ask' } } } });

    const first = await request(app).get('/api/permission-auto-accept');
    const second = await request(app).get('/api/permission-auto-accept');

    expect(first.body.modes).toEqual({ a: 'safety', c: 'ask' });
    expect(first.body.sessions).toEqual({ a: true, c: false });
    expect(second.body.revision).toBeGreaterThan(first.body.revision);
  });

  it('answers that the modes are not known when the session list could not be read', async () => {
    const { app } = await createServer({ sessions: { a: { permissions: { mode: 'auto' } } }, listFails: true });

    expect((await request(app).get('/api/permission-auto-accept')).status).toBe(503);
  });

  it('saves a mode while the session list could not be read, without replacing the modes the app holds, and announces them all once it can', async () => {
    const { app, records, broadcast, listRecovers } = await createServer({ sessions: { a: {}, b: { permissions: { mode: 'auto' } } }, listFails: true });

    const response = await request(app).put('/api/permission-auto-accept/sessions/a').send({ mode: 'safety' });

    expect(response.status).toBe(200);
    expect(modeOf(records, 'a')).toBe('safety');
    expect(response.body).toEqual({ sessions: { a: true }, modes: { a: 'safety' } });

    await listRecovers();
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalledTimes(1));
    expect(broadcast.mock.calls[0][0].properties.modes).toEqual({ a: 'safety', b: 'auto' });
  });

  it('hears of a request that waits for the user, so a Safety net or Accept everything session shows its card', async () => {
    const { app, broadcast, wire } = await createServer({ sessions: { a: { permissions: { mode: 'safety' } } } });
    await request(app).get('/api/permission-auto-accept');

    wire('permission.asked', { id: 'per_1', sessionID: 'a' });

    expect(broadcast).toHaveBeenCalledWith({
      type: 'openchamber:permission-auto-accept.left-for-user',
      properties: { permissionId: 'per_1', sessionId: 'a', directory: '/repo' },
    });
  });

  it('hears of a mode changed elsewhere once, with every mode', async () => {
    const { app, broadcast, setElsewhere, wire } = await createServer({ sessions: { a: {}, b: { permissions: { mode: 'auto' } } } });
    await request(app).get('/api/permission-auto-accept');

    setElsewhere('a', 'safety');
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalledTimes(1));
    wire('session.metadata.updated', { sessionID: 'a' });
    setElsewhere('b', 'ask');
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalledTimes(2));

    expect(broadcast.mock.calls.map(([event]) => [event.type, event.properties.modes])).toEqual([
      ['openchamber:permission-auto-accept.updated', { a: 'safety', b: 'auto' }],
      ['openchamber:permission-auto-accept.updated', { a: 'safety', b: 'ask' }],
    ]);
    expect(broadcast.mock.calls[1][0].properties.sessions).toEqual({ a: true, b: false });
  });

  it('announces nothing until an older app has asked, and nothing about a session in an isolated space', async () => {
    const { app, broadcast, setElsewhere, wire } = await createServer({ sessions: { a: {} } });

    wire('permission.asked', { id: 'per_1', sessionID: 'a' });
    setElsewhere('a', 'auto');
    await request(app).get('/api/permission-auto-accept');
    wire('permission.asked', { id: 'per_2', sessionID: 'a' }, { spaceId: '0123456789ab' });
    wire('permission.asked', { id: 'per_3', sessionID: 'a' });

    expect(broadcast.mock.calls.map(([event]) => event.properties.permissionId)).toEqual(['per_3']);
  });
});
