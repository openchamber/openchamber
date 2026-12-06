import { describe, expect, it, vi } from 'vitest';

import { createPermissionAutoAcceptRuntime, sessionModeOf } from './runtime.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';

const notFound = (id) => Object.assign(new Error(`Session not found: ${id}`), { _tag: 'SessionNotFoundError' });

/** OpenCode's sessions as the runtime sees them: records with a parent and metadata, written through merge patches. */
const createSessions = (initial = {}) => {
  const records = new Map(Object.entries(initial).map(([id, record]) => [id, { parentID: null, metadata: {}, ...record }]));
  const failing = new Set();
  return {
    records,
    failing,
    modeOf: (id) => sessionModeOf(records.get(id)?.metadata),
    readSession: async (id) => {
      const record = records.get(id);
      if (!record) throw notFound(id);
      return { parentID: record.parentID, metadata: record.metadata };
    },
    updateMetadata: vi.fn(async (id, decide) => {
      if (failing.has(id)) throw new Error('OpenCode is not reachable');
      const record = records.get(id);
      if (!record) throw notFound(id);
      const patch = decide(record.metadata);
      if (patch) record.metadata = mergeMetadataPatch(record.metadata, patch);
    }),
  };
};

const createRuntime = ({ sessions = createSessions(), settings = {}, defaultMode, legacySafety = false } = {}) => {
  const readDefaultMode = vi.fn(async () => defaultMode);
  let eventHandler;
  let statusHandler;
  const state = { settings };
  const persistSettings = vi.fn(async (changes) => { state.settings = { ...state.settings, ...changes }; });
  const runtime = createPermissionAutoAcceptRuntime({
    globalEventHub: {
      subscribeEvent(handler) { eventHandler = handler; return () => {}; },
      subscribeStatus(handler) { statusHandler = handler; return () => {}; },
    },
    buildOpenCodeUrl: () => 'http://opencode.test/',
    getOpenCodeAuthHeaders: () => ({}),
    readSettingsFromDiskMigrated: async () => state.settings,
    persistSettings,
    readSession: sessions.readSession,
    updateMetadata: sessions.updateMetadata,
    resolveLegacyEnabledMode: async () => (legacySafety ? 'safety' : 'auto'),
    readDefaultMode,
  });
  runtime.start();
  const emit = (payload, directory = '/repo') => eventHandler({ payload, directory, translated: () => [payload] });
  const created = (info) => emit({ type: 'session.created', properties: { info } });
  const forked = (sessionID, parentID) => emit({ type: 'session.forked', properties: { sessionID, parentID } });
  const connect = () => statusHandler({ type: 'connect' });
  // A handler ran to its end once the default was read and every write it started settled.
  const settled = async () => {
    await vi.waitFor(() => expect(readDefaultMode).toHaveBeenCalled());
    await Promise.all(sessions.updateMetadata.mock.results.map((result) => result.value));
  };
  return { runtime, sessions, state, persistSettings, created, forked, connect, settled };
};

describe('session permission modes', () => {
  it('writes the default mode onto a new top-level session, and nothing for ask', async () => {
    const sessions = createSessions({ root: {}, other: {} });
    const { created } = createRuntime({ sessions, defaultMode: 'safety' });
    created({ id: 'root' });
    await vi.waitFor(() => expect(sessions.modeOf('root')).toBe('safety'));

    const quiet = createRuntime({ sessions, defaultMode: 'ask' });
    quiet.created({ id: 'other' });
    await quiet.settled();
    expect(sessions.modeOf('other')).toBeNull();
  });

  it('keeps a mode the creating flow already wrote over the default', async () => {
    const sessions = createSessions({ picked: { metadata: { permissions: { mode: 'ask' } } } });
    const { created, settled } = createRuntime({ sessions, defaultMode: 'auto' });
    created({ id: 'picked', metadata: { permissions: { mode: 'ask' } } });
    await settled();
    expect(sessions.modeOf('picked')).toBe('ask');
  });

  it('lets a subagent follow its parent by dropping the mode OpenCode copied, and keeps one of its own', async () => {
    const sessions = createSessions({
      parent: { metadata: { permissions: { mode: 'safety' } } },
      child: { parentID: 'parent', metadata: { permissions: { mode: 'safety' }, openchamber: { kind: 'x' } } },
      own: { parentID: 'parent', metadata: { permissions: { mode: 'ask' } } },
    });
    const { created } = createRuntime({ sessions, defaultMode: 'auto' });
    created({ id: 'child', parentID: 'parent', metadata: { permissions: { mode: 'safety' } } });
    created({ id: 'own', parentID: 'parent', metadata: { permissions: { mode: 'ask' } } });
    await vi.waitFor(() => expect(sessions.records.get('child').metadata).toEqual({ openchamber: { kind: 'x' } }));
    expect(sessions.modeOf('own')).toBe('ask');
  });

  it('gives a fork the mode its source runs in when OpenCode copied none, and keeps a copied one', async () => {
    const sessions = createSessions({
      parent: { metadata: { permissions: { mode: 'auto' } } },
      sub: { parentID: 'parent' },
      fork: {},
      copied: { metadata: { permissions: { mode: 'safety' } } },
    });
    const { forked } = createRuntime({ sessions, defaultMode: 'ask' });
    forked('fork', 'sub');
    forked('copied', 'parent');
    await vi.waitFor(() => expect(sessions.modeOf('fork')).toBe('auto'));
    expect(sessions.modeOf('copied')).toBe('safety');
  });

  it('sets a mode for a caller such as a scheduled task, a boolean meaning auto or ask', async () => {
    const sessions = createSessions({ task: {} });
    const { runtime } = createRuntime({ sessions });
    await expect(runtime.setSessionMode('task', true, '/repo')).resolves.toBe('auto');
    expect(sessions.modeOf('task')).toBe('auto');
    await runtime.setSessionMode('task', 'safety');
    expect(sessions.modeOf('task')).toBe('safety');
    await expect(runtime.setSessionMode('task', 'always')).rejects.toThrow(TypeError);
    await expect(runtime.setSessionMode('', 'ask')).rejects.toThrow(TypeError);
  });
});

describe('moving the modes stored in settings into session metadata', () => {
  const stored = (sessions, revision = 4) => ({ permissionAutoAccept: { sessions, revision } });

  it('moves every stored mode onto its session once and stops reading the old list', async () => {
    const sessions = createSessions({ a: {}, b: {}, c: {}, newer: { metadata: { permissions: { mode: 'ask' } } } });
    const { runtime, state, persistSettings } = createRuntime({
      sessions,
      settings: stored({ a: 'safety', b: 'auto', c: 'ask', newer: 'auto', gone: 'safety' }),
    });
    await runtime.migrate();
    expect(['a', 'b', 'c', 'newer'].map(sessions.modeOf)).toEqual(['safety', 'auto', 'ask', 'ask']);
    expect(state.settings.permissionAutoAccept).toEqual({ sessions: {}, revision: 5 });
    await runtime.migrate();
    expect(persistSettings).toHaveBeenCalledTimes(1);
  });

  it('turns pre-modes on/off entries into safety when the old safety net was on', async () => {
    const sessions = createSessions({ on: {}, off: {} });
    const { runtime } = createRuntime({ sessions, settings: stored({ on: true, off: false }), legacySafety: true });
    await runtime.migrate();
    expect([sessions.modeOf('on'), sessions.modeOf('off')]).toEqual(['safety', 'ask']);
  });

  it('keeps what OpenCode could not take and moves it on the next connect', async () => {
    const sessions = createSessions({ a: {}, b: {} });
    sessions.failing.add('b');
    const { runtime, state, connect } = createRuntime({ sessions, settings: stored({ a: 'auto', b: 'safety' }) });
    await runtime.migrate();
    expect(state.settings.permissionAutoAccept.sessions).toEqual({ b: 'safety' });
    sessions.failing.delete('b');
    connect();
    await vi.waitFor(() => expect(sessions.modeOf('b')).toBe('safety'));
    await vi.waitFor(() => expect(state.settings.permissionAutoAccept.sessions).toEqual({}));
  });

  it('writes nothing to settings while OpenCode takes none of them', async () => {
    const sessions = createSessions({ a: {} });
    sessions.failing.add('a');
    const { runtime, persistSettings } = createRuntime({ sessions, settings: stored({ a: 'auto' }) });
    await runtime.migrate();
    expect(persistSettings).not.toHaveBeenCalled();
  });
});
