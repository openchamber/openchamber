import { describe, expect, it, vi } from 'vitest';

import { createPermissionAutoAcceptRuntime, sessionModeOf, withStoredSessionMode } from './runtime.js';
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
  const state = { settings };
  const persistSettings = vi.fn(async (changes) => { state.settings = { ...state.settings, ...changes }; });
  const runtime = createPermissionAutoAcceptRuntime({
    globalEventHub: {
      subscribeEvent(handler) { eventHandler = handler; return () => {}; },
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
  const prompted = (sessionID) => emit({ type: 'message.updated', properties: { sessionID, info: { id: 'msg', sessionID, role: 'user' } } });
  const busy = (sessionID) => emit({ type: 'session.status', properties: { sessionID, status: { type: 'busy' } } });
  // A handler ran to its end once the default was read and every write it started settled.
  const settled = async () => {
    await vi.waitFor(() => expect(readDefaultMode).toHaveBeenCalled());
    await Promise.all(sessions.updateMetadata.mock.results.map((result) => result.value));
  };
  return { runtime, sessions, state, persistSettings, emit, created, forked, prompted, busy, settled };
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

describe('the modes stored in settings before they lived in session metadata', () => {
  const stored = (sessions, revision = 4) => ({ permissionAutoAccept: { sessions, revision } });

  it('writes to no session on start and moves a mode when its session starts a turn', async () => {
    const sessions = createSessions({ a: {}, b: {} });
    const { runtime, state, prompted, busy } = createRuntime({ sessions, settings: stored({ a: 'safety', b: 'auto' }) });
    await expect(runtime.storedModes()).resolves.toEqual(new Map([['a', 'safety'], ['b', 'auto']]));
    expect(sessions.updateMetadata).not.toHaveBeenCalled();
    expect(state.settings).toEqual(stored({ a: 'safety', b: 'auto' }));

    prompted('a');
    busy('a');
    await vi.waitFor(() => expect(state.settings.permissionAutoAccept).toEqual({ sessions: { b: 'auto' }, revision: 5 }));
    expect([sessions.modeOf('a'), sessions.modeOf('b')]).toEqual(['safety', null]);
  });

  it('ignores a turn of a session without a stored mode and the end of a turn', async () => {
    const sessions = createSessions({ a: {}, other: {} });
    const { runtime, emit, prompted } = createRuntime({ sessions, settings: stored({ a: 'auto' }) });
    await runtime.storedModes();
    prompted('other');
    emit({ type: 'session.status', properties: { sessionID: 'a', status: { type: 'idle' } } });
    emit({ type: 'message.updated', properties: { sessionID: 'a', info: { id: 'msg', sessionID: 'a', role: 'assistant' } } });
    await runtime.storedModes();
    expect(sessions.updateMetadata).not.toHaveBeenCalled();
  });

  it('turns pre-modes on/off entries into modes once, safety when the old safety net was on', async () => {
    const { runtime, state } = createRuntime({ settings: stored({ on: true, off: false }), legacySafety: true });
    await expect(runtime.storedModes()).resolves.toEqual(new Map([['on', 'safety'], ['off', 'ask']]));
    expect(state.settings.permissionAutoAccept).toEqual({ sessions: { on: 'safety', off: 'ask' }, revision: 5 });
  });

  it('keeps the mode a session got meanwhile and forgets a session that is gone', async () => {
    const sessions = createSessions({ newer: { metadata: { permissions: { mode: 'ask' } } } });
    const { state, prompted } = createRuntime({ sessions, settings: stored({ newer: 'auto', gone: 'safety' }) });
    prompted('newer');
    prompted('gone');
    await vi.waitFor(() => expect(state.settings.permissionAutoAccept.sessions).toEqual({}));
    expect(sessions.modeOf('newer')).toBe('ask');
  });

  it('keeps a mode OpenCode could not take for the next turn', async () => {
    const sessions = createSessions({ a: {} });
    sessions.failing.add('a');
    const { state, persistSettings, prompted } = createRuntime({ sessions, settings: stored({ a: 'auto' }) });
    prompted('a');
    await vi.waitFor(() => expect(sessions.updateMetadata).toHaveBeenCalledTimes(1));
    await sessions.updateMetadata.mock.results[0].value.catch(() => undefined);
    expect(persistSettings).not.toHaveBeenCalled();
    sessions.failing.delete('a');
    prompted('a');
    await vi.waitFor(() => expect(state.settings.permissionAutoAccept.sessions).toEqual({}));
    expect(sessions.modeOf('a')).toBe('auto');
  });

  it('moves the mode of the nearest parent when a turn starts in a session that follows it', async () => {
    const sessions = createSessions({ old: {}, child: { parentID: 'old' }, own: { parentID: 'old', metadata: { permissions: { mode: 'ask' } } } });
    const { state, prompted } = createRuntime({ sessions, settings: stored({ old: 'auto', other: 'safety' }) });
    prompted('own');
    await vi.waitFor(() => expect(sessions.updateMetadata).not.toHaveBeenCalled());
    prompted('child');
    await vi.waitFor(() => expect(state.settings.permissionAutoAccept.sessions).toEqual({ other: 'safety' }));
    expect([sessions.modeOf('old'), sessions.modeOf('child')]).toEqual(['auto', null]);
  });

  it('counts as the mode of a session that has none: for its subagents and for a fork', async () => {
    const sessions = createSessions({ old: {}, child: { parentID: 'old' }, fork: {} });
    const { runtime, forked } = createRuntime({ sessions, settings: stored({ old: 'auto' }) });
    await expect(runtime.effectiveMode('child', '/repo')).resolves.toBe('auto');
    forked('fork', 'child');
    await vi.waitFor(() => expect(sessions.modeOf('fork')).toBe('auto'));
    expect(sessions.modeOf('old')).toBeNull();
  });

  it('shows on the session record a client reads, unless the session has its own mode', () => {
    const modes = new Map([['old', 'auto'], ['newer', 'auto']]);
    expect(withStoredSessionMode({ id: 'old', title: 'Old', metadata: { openchamber: { work: {} } } }, modes))
      .toEqual({ id: 'old', title: 'Old', metadata: { openchamber: { work: {} }, permissions: { mode: 'auto' } } });
    expect(withStoredSessionMode({ id: 'old' }, modes).metadata).toEqual({ permissions: { mode: 'auto' } });
    const newer = { id: 'newer', metadata: { permissions: { mode: 'ask' } } };
    expect(withStoredSessionMode(newer, modes)).toBe(newer);
    const other = { id: 'other', metadata: {} };
    expect(withStoredSessionMode(other, modes)).toBe(other);
  });
});
