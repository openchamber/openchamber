import { describe, expect, it, vi } from 'vitest';
import { createPermissionAutoAcceptRuntime } from './runtime.js';
import { translateWireEvent, wireEventDirectory } from '../event-stream/translate-v2.js';

const createRuntime = ({ stored, fetchImpl, retryDelaysMs = [0], evaluatePermission, onPermissionReplied, resolveLegacyEnabledMode, broadcastGlobalUiEvent, beforePersist } = {}) => {
  let settings = stored ?? { permissionAutoAccept: { sessions: {} } };
  let eventHandler;
  let statusHandler;
  const runtime = createPermissionAutoAcceptRuntime({
    globalEventHub: {
      subscribeEvent(handler) { eventHandler = handler; return () => {}; },
      subscribeStatus(handler) { statusHandler = handler; return () => {}; },
    },
    buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    readSettingsFromDiskMigrated: async () => settings,
    persistSettings: async (changes) => {
      await beforePersist?.(changes);
      settings = { ...settings, ...changes };
    },
    fetchImpl: fetchImpl ?? vi.fn(async () => new Response('[]')),
    retryDelaysMs,
    evaluatePermission,
    onPermissionReplied,
    resolveLegacyEnabledMode,
    broadcastGlobalUiEvent,
  });
  runtime.start();
  return {
    runtime,
    getSettings: () => settings,
    // The hub hands server-side subscribers already-translated events.
    emit: (payload, directory = '/project') => eventHandler({ payload, directory, translated: () => [payload] }),
    emitWire: (payload) => eventHandler({ payload, directory: wireEventDirectory(payload), translated: () => translateWireEvent(payload) }),
    connect: () => statusHandler({ type: 'connect' }),
  };
};

const directoryHeader = (init) => {
  const value = init?.headers?.['x-opencode-directory'];
  return typeof value === 'string' ? decodeURIComponent(value) : null;
};

const flush = async () => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
};

describe('permission auto-accept runtime', () => {
  it.each(['ask', 'safety', 'auto'])('inherits %s through the real wire-event translator', async (mode) => {
    const broadcastGlobalUiEvent = vi.fn();
    const { runtime, emitWire } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { source: mode } }, permissionDefaultMode: 'auto' },
      broadcastGlobalUiEvent,
    });
    emitWire({
      id: 'evt_fork', created: 1000, type: 'session.forked',
      data: { sessionID: 'fork', parentID: 'source' },
      location: { directory: '/project' },
    });
    await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe(mode);
    expect((await runtime.load()).modes.fork).toBe(mode);
    expect(broadcastGlobalUiEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'openchamber:permission-auto-accept.updated',
      properties: expect.objectContaining({ modes: { source: mode, fork: mode } }),
    }));
  });

  it('persists explicit session modes across runtime restarts', async () => {
    const first = createRuntime();
    await first.runtime.setSessionPolicy('root', 'safety');
    await first.runtime.setSessionPolicy('manual', 'ask');

    const second = createRuntime({ stored: first.getSettings() });
    // `sessions` keeps the on/off shape older clients read.
    await expect(second.runtime.load()).resolves.toEqual({
      sessions: { root: true, manual: false },
      modes: { root: 'safety', manual: 'ask' },
      revision: 2,
    });
  });

  it('takes on/off from clients that predate the modes as auto and ask', async () => {
    const { runtime } = createRuntime();
    await runtime.setSessionPolicy('on', true);
    await runtime.setSessionPolicy('off', false);
    expect((await runtime.load()).modes).toEqual({ on: 'auto', off: 'ask' });
    await expect(runtime.setSessionPolicy('bad', 'always')).rejects.toThrow(TypeError);
  });

  it('converts a pre-modes policy once, as safety when the old safety net was on', async () => {
    const resolveLegacyEnabledMode = vi.fn(async () => 'safety');
    const { runtime, getSettings } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: true, child: false }, revision: 3 } },
      resolveLegacyEnabledMode,
    });
    expect((await runtime.load()).modes).toEqual({ root: 'safety', child: 'ask' });
    expect(getSettings().permissionAutoAccept).toEqual({ sessions: { root: 'safety', child: 'ask' }, revision: 3 });

    const restarted = createRuntime({ stored: getSettings(), resolveLegacyEnabledMode });
    await restarted.runtime.load();
    expect(resolveLegacyEnabledMode).toHaveBeenCalledTimes(1);
  });

  it('writes the default mode onto a new top-level session only', async () => {
    const { runtime, emit, getSettings } = createRuntime();
    await runtime.load();
    getSettings().permissionDefaultMode = 'safety';
    emit({ type: 'session.created', properties: { info: { id: 'root' } } });
    emit({ type: 'session.created', properties: { info: { id: 'child', parentID: 'root' } } });
    await flush();
    await expect(runtime.resolveSessionMode('root', '/project')).resolves.toBe('safety');
    expect((await runtime.load()).modes).toEqual({ root: 'safety' });
    // The subagent inherits instead.
    await expect(runtime.resolveSessionMode('child', '/project')).resolves.toBe('safety');
  });

  it('keeps a mode the creating flow already set over the default', async () => {
    const { runtime, emit, getSettings } = createRuntime();
    await runtime.setSessionPolicy('root', 'ask');
    getSettings().permissionDefaultMode = 'auto';
    emit({ type: 'session.created', properties: { info: { id: 'root' } } });
    await flush();
    await expect(runtime.resolveSessionMode('root', '/project')).resolves.toBe('ask');
  });

  it('saves the next mode change after one failed to persist', async () => {
    let failNext = true;
    const { runtime, getSettings } = createRuntime({
      beforePersist: async () => {
        if (!failNext) return;
        failNext = false;
        throw new Error('ENOSPC: no space left on device, write');
      },
    });

    await expect(runtime.setSessionPolicy('root', 'auto')).rejects.toThrow('ENOSPC');
    expect((await runtime.load()).modes).toEqual({});

    await expect(runtime.setSessionPolicy('root', 'safety')).resolves.toMatchObject({ modes: { root: 'safety' }, revision: 1 });
    expect(getSettings().permissionAutoAccept).toEqual({ sessions: { root: 'safety' }, revision: 1 });
  });

  it('increments the authoritative policy revision', async () => {
    const { runtime, getSettings } = createRuntime();

    await expect(runtime.setSessionPolicy('root', true)).resolves.toMatchObject({ revision: 1 });
    await expect(runtime.setSessionPolicy('child', false)).resolves.toMatchObject({ revision: 2 });
    expect(getSettings().permissionAutoAccept.revision).toBe(2);
  });

  it.each(['ask', 'safety', 'auto'])('copies %s onto a fork independently of the default and later source changes', async (mode) => {
    const { runtime, emit, getSettings } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { source: mode } }, permissionDefaultMode: 'auto' },
    });
    emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
    await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe(mode);
    expect((await runtime.load()).modes.fork).toBe(mode);
    await runtime.setSessionPolicy('source', mode === 'ask' ? 'auto' : 'ask');
    emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
    await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe(mode);
    const restarted = createRuntime({ stored: getSettings() });
    await expect(restarted.runtime.resolveSessionMode('fork', '/project')).resolves.toBe(mode);
  });

  it('resolves the source lineage before answering the first permission in a fork', async () => {
    let release;
    const sourceRecord = new Promise((resolve) => { release = resolve; });
    const fetchImpl = vi.fn(async (url) => {
      if (new URL(url).pathname === '/api/session/source') return sourceRecord;
      return Response.json([]);
    });
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { ancestor: 'auto' } } }, fetchImpl,
    });
    emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
    const firstPermission = runtime.processPermission({ id: 'first', sessionID: 'fork' }, '/project');
    await flush();
    expect(fetchImpl.mock.calls.some(([url]) => new URL(url).pathname.endsWith('/reply'))).toBe(false);
    release(Response.json({ id: 'source', parentID: 'ancestor', location: { directory: '/project' } }));
    await expect(firstPermission).resolves.toBe(true);
    expect((await runtime.load()).modes.fork).toBe('auto');
  });

  it('preserves an explicit fork choice made while source lineage is loading', async () => {
    let release;
    const sourceRecord = new Promise((resolve) => { release = resolve; });
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { ancestor: 'auto' } } },
      fetchImpl: async (url) => new URL(url).pathname === '/api/session/source' ? sourceRecord : Response.json([]),
    });
    emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
    await flush();
    await runtime.setSessionPolicy('fork', 'ask');
    release(Response.json({ id: 'source', parentID: 'ancestor' }));
    await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe('ask');
    expect((await runtime.load()).modes.fork).toBe('ask');
  });

  it('leaves a fork unconfigured when its source cannot be read', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { runtime, emit } = createRuntime({
        stored: { permissionAutoAccept: { sessions: {} }, permissionDefaultMode: 'auto' },
        fetchImpl: async () => new Response('', { status: 503 }),
      });
      emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
      await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe('ask');
      expect((await runtime.load()).modes).toEqual({});
      expect(warning).toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });

  it('copies the source fallback ask even when new sessions default to auto', async () => {
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: {} }, permissionDefaultMode: 'auto' },
      fetchImpl: async (url) => Response.json(new URL(url).pathname === '/api/session/source' ? { id: 'source' } : []),
    });
    emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
    await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe('ask');
    expect((await runtime.load()).modes.fork).toBe('ask');
  });

  it('waits for inheritance when forking a newly forked session', async () => {
    const { runtime, emit } = createRuntime({ stored: { permissionAutoAccept: { sessions: { source: 'safety' } } } });
    emit({ type: 'session.forked', properties: { sessionID: 'first', parentID: 'source' } });
    emit({ type: 'session.forked', properties: { sessionID: 'second', parentID: 'first' } });
    await expect(runtime.resolveSessionMode('second', '/project')).resolves.toBe('safety');
    expect((await runtime.load()).modes).toEqual({ source: 'safety', first: 'safety', second: 'safety' });
  });

  it('keeps persisted policy after a failed fork write and allows later writes', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const beforePersist = vi.fn().mockRejectedValueOnce(new Error('disk unavailable'));
    try {
      const { runtime, emit, getSettings } = createRuntime({
        stored: { permissionAutoAccept: { sessions: { source: 'auto' } } }, beforePersist,
      });
      emit({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'source' } });
      await expect(runtime.resolveSessionMode('fork', '/project')).resolves.toBe('ask');
      expect(getSettings().permissionAutoAccept.sessions).toEqual({ source: 'auto' });
      await runtime.setSessionPolicy('other', 'ask');
      expect((await runtime.load()).modes).toEqual({ source: 'auto', other: 'ask' });
    } finally {
      warning.mockRestore();
    }
  });

  it('uses nearest explicit ancestor policy for subagents', async () => {
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: true, child: false } } },
    });
    emit({ type: 'session.created', properties: { info: { id: 'child', parentID: 'root' } } });
    emit({ type: 'session.created', properties: { info: { id: 'grandchild', parentID: 'child' } } });
    await expect(runtime.isSessionAutoAccepting('grandchild', '/project')).resolves.toBe(false);
    await runtime.setSessionPolicy('child', true);
    await expect(runtime.isSessionAutoAccepting('grandchild', '/project')).resolves.toBe(true);
  });

  it('keeps a subagent\'s lineage when a later partial update names only its title', async () => {
    const fetchImpl = vi.fn(async () => Response.json({}));
    const { runtime, emit } = createRuntime({ fetchImpl });
    await runtime.setSessionPolicy('root', true);
    emit({ type: 'session.created', properties: { info: { id: 'child', parentID: 'root', directory: '/project' } } });
    // v2 renames arrive as partial session records without parentID.
    emit({ type: 'session.updated', properties: { info: { id: 'child', title: 'Subagent' } } });
    emit({ type: 'permission.asked', properties: { id: 'p1', sessionID: 'child', permission: 'bash', metadata: {} } });
    await flush();
    const replies = fetchImpl.mock.calls.map(([url]) => new URL(url).pathname).filter((path) => path.endsWith('/reply'));
    expect(replies).toEqual(['/api/session/child/permission/p1/reply']);
  });

  it('fetches missing subagent lineage before replying', async () => {
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/api/permission/request') return new Response('[]');
      if (path === '/api/session/child') return Response.json({ id: 'child', parentID: 'root', directory: '/project' });
      if (init.method === 'POST') return Response.json({});
      return new Response('', { status: 404 });
    });
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: true } } },
      fetchImpl,
    });
    await expect(runtime.processPermission({ id: 'perm', sessionID: 'child' }, '/project')).resolves.toBe(true);
    // v2 scopes a permission reply under its session.
    expect(fetchImpl.mock.calls.some(([url, init]) => new URL(url).pathname === '/api/session/child/permission/perm/reply' && init.method === 'POST')).toBe(true);
  });

  it('fetches the lineage of a subagent first seen through a partial update', async () => {
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/api/session/child') return Response.json({ data: { id: 'child', parentID: 'root', location: { directory: '/project' } } });
      if (init.method === 'POST') return Response.json({});
      return new Response('[]');
    });
    const { runtime, emit } = createRuntime({ stored: { permissionAutoAccept: { sessions: { root: 'auto' } } }, fetchImpl });
    // After a restart, a running subagent's first event is its usage update,
    // which carries no parentID.
    emit({ type: 'session.updated', properties: { info: { id: 'child', cost: 0.1 } } });
    await expect(runtime.processPermission({ id: 'perm', sessionID: 'child' }, '/project')).resolves.toBe(true);
    await expect(runtime.isPermissionAutoAnswered('child', '/project', 'perm')).resolves.toBe(true);
    expect(fetchImpl.mock.calls.some(([url, init]) => new URL(url).pathname === '/api/session/child/permission/perm/reply' && init.method === 'POST')).toBe(true);
  });

  it('trusts a created session without a parent as top-level', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    const { runtime, emit } = createRuntime({ fetchImpl });
    emit({ type: 'session.created', properties: { info: { id: 'root' } } });
    emit({ type: 'session.updated', properties: { info: { id: 'root', title: 'Renamed' } } });
    await expect(runtime.resolveSessionMode('root', '/project')).resolves.toBe('ask');
    expect(fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === '/api/session/root')).toBe(false);
  });

  it('retries a failed lineage lookup before leaving the request for the user', async () => {
    let lookups = 0;
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/api/session/child') {
        lookups += 1;
        return lookups === 1 ? new Response('', { status: 503 }) : Response.json({ id: 'child', parentID: 'root' });
      }
      if (init.method === 'POST') return Response.json({});
      return new Response('[]');
    });
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'auto' } } },
      fetchImpl,
      retryDelaysMs: [0, 0],
    });
    await expect(runtime.processPermission({ id: 'perm', sessionID: 'child' }, '/project')).resolves.toBe(true);
    expect(lookups).toBe(2);
    expect(fetchImpl.mock.calls.some(([url, init]) => new URL(url).pathname === '/api/session/child/permission/perm/reply' && init.method === 'POST')).toBe(true);
  });

  it('lets notifications wait for the retried reply when their own lineage lookup fails', async () => {
    let replyLookups = 0;
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/api/session/child') {
        // The notification asks with another directory; its lookup always fails.
        if (directoryHeader(init) === '/notify') return new Response('', { status: 503 });
        replyLookups += 1;
        return replyLookups === 1 ? new Response('', { status: 503 }) : Response.json({ id: 'child', parentID: 'root' });
      }
      if (init.method === 'POST') return Response.json({});
      return new Response('[]');
    });
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'auto' } } },
      fetchImpl,
      retryDelaysMs: [0, 0],
    });
    const replied = runtime.processPermission({ id: 'perm', sessionID: 'child' }, '/project');
    await expect(runtime.isPermissionAutoAnswered('child', '/notify', 'perm')).resolves.toBe(true);
    await expect(replied).resolves.toBe(true);
  });

  it.each(['23', 23])('retries a transient reply failure and deduplicates concurrent requests for %j', async (id) => {
    let replyAttempts = 0;
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/api/permission/request') return new Response('[]');
      if (path === '/api/session/root/permission/23/reply' && init.method === 'POST') {
        replyAttempts += 1;
        return replyAttempts === 1 ? new Response('', { status: 503 }) : Response.json({});
      }
      return Response.json({ id: 'root' });
    });
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: true } } },
      fetchImpl,
      retryDelaysMs: [0, 0],
    });
    const permission = { id, sessionID: 'root' };
    const first = runtime.processPermission(permission, '/project');
    const second = runtime.processPermission({ ...permission, id: '23' }, '/project');
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(replyAttempts).toBe(2);
    await expect(runtime.processPermission(permission, '/project')).resolves.toBe(true);
    expect(replyAttempts).toBe(3);
  });

  // A list without a directory answers for OpenCode's working directory only
  // and makes OpenCode start it, MCP servers included.
  it('never lists pending permissions without a directory', async () => {
    const fetchImpl = vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path === '/api/session/active') return Response.json({ data: {} });
      return Response.json([]);
    });
    const { runtime, connect } = createRuntime({ fetchImpl });
    connect();
    await runtime.reconcilePending();

    const lists = fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname === '/api/permission/request');
    expect(lists).toEqual([]);
  });

  it('accepts existing pending permissions when a session policy is enabled', async () => {
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const parsed = new URL(url);
      const path = parsed.pathname;
      if (path === '/api/permission/request') {
        return directoryHeader(init) === '/project'
          ? Response.json([
            { id: 'root-pending', sessionID: 'root' },
            { id: 'other-pending', sessionID: 'other' },
          ])
          : Response.json([]);
      }
      if (path === '/api/session/root/permission/root-pending/reply' && init.method === 'POST') return Response.json({});
      if (path === '/api/session/other') return Response.json({ id: 'other' });
      return new Response('', { status: 404 });
    });
    const { runtime } = createRuntime({ fetchImpl });

    await runtime.setSessionPolicy('root', true, '/project');

    const replyPaths = fetchImpl.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([url]) => new URL(url).pathname);
    expect(replyPaths).toEqual(['/api/session/root/permission/root-pending/reply']);
    // OpenCode 2.x scopes the pending list by header, not by query.
    expect(fetchImpl.mock.calls.some(([, init]) => directoryHeader(init) === '/project')).toBe(true);
    expect(await runtime.load()).toEqual({ sessions: { root: true }, modes: { root: 'auto' }, revision: 1 });
  });

  it.each(['closed', 23])('does not revive replied permission %j from snapshots collected during reconciliation', async (id) => {
    const secondRead = Promise.withResolvers();
    const secondResponse = Promise.withResolvers();
    const closed = { id, sessionID: 'root' };
    const keepFirst = { id: 'keep-first', sessionID: 'root' };
    const keepSecond = { id: 'keep-second', sessionID: 'root' };
    let hold = true;
    const evaluatePermission = vi.fn(async ({ id }) => ({ action: id === closed.id && hold ? 'hold' : 'accept' }));
    const onPermissionReplied = vi.fn(() => { hold = false; });
    const fetchImpl = vi.fn(async (url, init) => {
      if (new URL(url).pathname !== '/api/permission/request') return Response.json({ data: {} });
      if (directoryHeader(init) === '/first') return Response.json({ data: [closed, keepFirst] });
      secondRead.resolve();
      return secondResponse.promise;
    });
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety' } } },
      fetchImpl,
      evaluatePermission,
      onPermissionReplied,
    });
    await runtime.processPermission(closed, '/first');
    evaluatePermission.mockClear();

    const reconcile = runtime.reconcilePending({ directories: ['/first', '/second'] });
    await secondRead.promise;
    emit({ type: 'permission.replied', properties: { sessionID: 'root', requestID: String(id) } }, '/first');
    secondResponse.resolve(Response.json({ data: [closed, keepSecond] }));
    await reconcile;

    expect(onPermissionReplied).toHaveBeenCalledExactlyOnceWith('root', String(id));
    expect(evaluatePermission.mock.calls.map(([permission, directory]) => [permission, directory])).toEqual([
      [keepFirst, '/first'],
      [keepSecond, '/second'],
    ]);
    const replies = fetchImpl.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => new URL(url).pathname);
    expect(replies).toEqual([
      '/api/session/root/permission/keep-first/reply',
      '/api/session/root/permission/keep-second/reply',
    ]);
  });

  it.each([false, true])('reconciles equal reply IDs in different sessions independently (reply event: %s)', async (answered) => {
    const listed = Promise.withResolvers();
    const release = Promise.withResolvers();
    const first = { id: 23, sessionID: 'first' };
    const second = { id: '23', sessionID: 'second' };
    const fetchImpl = vi.fn(async (url) => {
      if (new URL(url).pathname !== '/api/permission/request') return Response.json({ data: {} });
      listed.resolve();
      return release.promise;
    });
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { first: 'auto', second: 'auto' } } },
      fetchImpl,
    });
    const task = runtime.reconcilePending({ directories: ['/project'] });
    await listed.promise;
    if (answered) emit({ type: 'permission.replied', properties: { sessionID: first.sessionID, requestID: '23' } });
    release.resolve(Response.json({ data: [first, second] }));
    await task;

    const replies = fetchImpl.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => new URL(url).pathname);
    expect(replies).toEqual(answered
      ? ['/api/session/second/permission/23/reply']
      : ['/api/session/first/permission/23/reply', '/api/session/second/permission/23/reply']);
  });

  it('cancels one session without changing a concurrent reply or the other session outcome', async () => {
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const first = { id: 23, sessionID: 'first' };
    const second = { id: '23', sessionID: 'second' };
    const evaluatePermission = vi.fn(async (permission) => {
      if (permission.sessionID === first.sessionID) {
        started.resolve();
        await release.promise;
        return { action: 'accept' };
      }
      return { action: 'hold' };
    });
    const broadcastGlobalUiEvent = vi.fn();
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { first: 'safety', second: 'safety' } } },
      evaluatePermission,
      broadcastGlobalUiEvent,
    });
    const firstAttempt = runtime.processPermission(first, '/project');
    await started.promise;
    const secondAttempt = runtime.processPermission(second, '/project');
    emit({ type: 'permission.replied', properties: { sessionID: first.sessionID, requestID: '23' } });
    release.resolve();
    await Promise.all([firstAttempt, secondAttempt]);

    expect(evaluatePermission.mock.calls.map(([permission]) => permission)).toEqual([first, second]);
    expect(broadcastGlobalUiEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'openchamber:permission-auto-accept.left-for-user',
      properties: expect.objectContaining({ permissionId: '23', sessionId: 'second' }),
    }));
    await expect(runtime.isPermissionAutoAnswered('first', '/project', '23')).resolves.toBe(true);
    await expect(runtime.isPermissionAutoAnswered('second', '/project', '23')).resolves.toBe(false);
  });

  it.each(['lineage', 'classifier accept', 'classifier hold', 'reply'].flatMap((stage) =>
    ['pending', 23].map((id) => [stage, id]),
  ))('stops a permission closed while waiting on %s for %j', async (stage, id) => {
    const reachedWait = Promise.withResolvers();
    const release = Promise.withResolvers();
    const permission = { id, sessionID: 'child' };
    const pause = async (what) => {
      if (stage !== what) return;
      reachedWait.resolve();
      await release.promise;
    };
    const evaluatePermission = vi.fn(async () => {
      if (stage.startsWith('classifier')) await pause(stage);
      return { action: stage === 'classifier hold' ? 'hold' : 'accept' };
    });
    const fetchImpl = vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path === '/api/session/child') {
        await pause('lineage');
        return Response.json({ data: { id: 'child', parentID: 'root' } });
      }
      if (path.endsWith('/reply')) {
        await pause('reply');
        return new Response(null, { status: 503 });
      }
      return Response.json({ data: {} });
    });
    const onPermissionReplied = vi.fn();
    const broadcastGlobalUiEvent = vi.fn();
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety' } } },
      retryDelaysMs: [0, 0],
      fetchImpl,
      evaluatePermission,
      onPermissionReplied,
      broadcastGlobalUiEvent,
    });
    const task = runtime.processPermission(permission, '/project');
    await reachedWait.promise;
    emit({ type: 'permission.replied', properties: { sessionID: permission.sessionID, requestID: String(id) } });
    release.resolve();
    await task;

    const replies = fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/reply'));
    expect(replies).toHaveLength(stage === 'reply' ? 1 : 0);
    expect(evaluatePermission).toHaveBeenCalledTimes(stage === 'lineage' ? 0 : 1);
    if (stage !== 'lineage') expect(evaluatePermission.mock.calls[0][0]).toEqual(permission);
    expect(onPermissionReplied).toHaveBeenCalledExactlyOnceWith(permission.sessionID, String(id));
    expect(broadcastGlobalUiEvent).not.toHaveBeenCalledWith(expect.objectContaining({
      type: 'openchamber:permission-auto-accept.left-for-user',
    }));
  });

  it('leaves a request held by the safety net unanswered and forgets it once replied', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    const verdicts = { held: { action: 'hold', score: 0.9, kind: 'git_history' }, safe: { action: 'accept', score: 0.1 } };
    const evaluatePermission = vi.fn(async (permission) => verdicts[permission.id]);
    const onPermissionReplied = vi.fn();
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety' } } },
      fetchImpl,
      evaluatePermission,
      onPermissionReplied,
    });
    await runtime.load();

    emit({ type: 'permission.asked', properties: { id: 'held', sessionID: 'root', permission: 'bash', metadata: {} } });
    emit({ type: 'permission.asked', properties: { id: 'safe', sessionID: 'root', permission: 'bash', metadata: {} } });
    await flush();

    const replies = fetchImpl.mock.calls.filter(([url]) => String(url).includes('/reply'));
    expect(replies.map(([url]) => String(url))).toEqual(['http://opencode.test/api/session/root/permission/safe/reply']);
    expect(directoryHeader(replies[0]?.[1])).toBe('/project');
    expect(evaluatePermission).toHaveBeenCalledTimes(2);

    // Notifications skip only the request that was answered.
    await expect(runtime.isPermissionAutoAnswered('root', '/project', 'safe')).resolves.toBe(true);
    await expect(runtime.isPermissionAutoAnswered('root', '/project', 'held')).resolves.toBe(false);

    emit({ type: 'permission.replied', properties: { sessionID: 'root', requestID: 'held', reply: 'once' } });
    expect(onPermissionReplied).toHaveBeenCalledWith('root', 'held');
  });

  it('tells clients about every request it left for the user, and only those', async () => {
    const fetchImpl = vi.fn(async (url) => (
      String(url).endsWith('/permission/broken/reply') ? new Response('', { status: 500 }) : Response.json({})
    ));
    const verdicts = { held: { action: 'hold' }, safe: { action: 'accept' }, broken: { action: 'accept' } };
    const broadcastGlobalUiEvent = vi.fn();
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety', manual: 'ask' } } },
      fetchImpl,
      evaluatePermission: async (permission) => verdicts[permission.id],
      broadcastGlobalUiEvent,
    });
    await runtime.load();

    for (const [id, sessionID] of [['held', 'root'], ['safe', 'root'], ['broken', 'root'], ['asked', 'manual']]) {
      emit({ type: 'permission.asked', properties: { id, sessionID } });
    }
    await flush();

    const leftForUser = broadcastGlobalUiEvent.mock.calls
      .map(([event]) => event)
      .filter((event) => event.type === 'openchamber:permission-auto-accept.left-for-user');
    expect(leftForUser).toEqual([
      { type: 'openchamber:permission-auto-accept.left-for-user', properties: { permissionId: 'held', sessionId: 'root', directory: '/project' } },
      { type: 'openchamber:permission-auto-accept.left-for-user', properties: { permissionId: 'broken', sessionId: 'root', directory: '/project' } },
    ]);
  });

  it('never consults the safety net in an auto session', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    const evaluatePermission = vi.fn(async () => ({ action: 'hold' }));
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'auto' } } },
      fetchImpl,
      evaluatePermission,
    });
    await runtime.load();
    emit({ type: 'permission.asked', properties: { id: 'p', sessionID: 'root', permission: 'bash', metadata: {} } });
    await flush();
    expect(evaluatePermission).not.toHaveBeenCalled();
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/permission/p/reply'))).toBe(true);
    await expect(runtime.isPermissionAutoAnswered('root', '/project', 'p')).resolves.toBe(true);
  });

  it('forwards unchecked pending-permission fields to the safety net unchanged', async () => {
    const permission = { id: 'pending', sessionID: 'root', action: 42, resources: 'unchecked' };
    const evaluatePermission = vi.fn(async () => ({ action: 'hold' }));
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety' } } },
      fetchImpl: async () => Response.json([permission]),
      evaluatePermission,
    });

    await runtime.reconcilePending({ directories: ['/project'] });

    expect(evaluatePermission).toHaveBeenCalledWith(permission, '/project', expect.any(AbortSignal));
  });

  it.each([23, true, ['pending'], { name: 'pending' }])('keeps a truthy JSON permission id unchanged: %j', async (id) => {
    const permission = { id, sessionID: 42, action: 17, resources: 'unchecked' };
    const evaluatePermission = vi.fn(async () => ({ action: 'accept' }));
    const fetchImpl = vi.fn(async (url) => Response.json(
      new URL(url).pathname === '/api/permission/request' ? [permission] : {},
    ));
    const { runtime } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { 42: 'safety' } } },
      fetchImpl,
      evaluatePermission,
    });

    await runtime.reconcilePending({ directories: ['/project'] });

    expect(evaluatePermission).toHaveBeenCalledWith(permission, '/project', expect.any(AbortSignal));
    expect(fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === `/api/session/42/permission/${encodeURIComponent(id)}/reply`)).toBe(true);
  });

  it('does not inherit a policy from an Object prototype member', async () => {
    const { runtime } = createRuntime({
      fetchImpl: async () => Response.json({ id: 'constructor' }),
    });

    await expect(runtime.resolveSessionMode('constructor', '/project')).resolves.toBe('ask');
    await expect(runtime.processPermission({ id: 'pending', sessionID: 'constructor' }, '/project')).resolves.toBe(false);
  });

  it('leaves a safety request for the user when the safety net gives no verdict', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    const { runtime, emit } = createRuntime({
      stored: { permissionAutoAccept: { sessions: { root: 'safety' } } },
      fetchImpl,
      evaluatePermission: async () => ({ action: 'hold', skipped: 'Jev timed out' }),
    });
    await runtime.load();
    emit({ type: 'permission.asked', properties: { id: 'p', sessionID: 'root', permission: 'bash', metadata: {} } });
    await flush();
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('/reply'))).toBe(false);
  });

  it('does not consult the safety net for sessions that are not auto-accepting', async () => {
    const evaluatePermission = vi.fn(async () => ({ action: 'hold' }));
    const { runtime, emit } = createRuntime({ evaluatePermission });
    await runtime.load();
    emit({ type: 'permission.asked', properties: { id: 'p', sessionID: 'manual', permission: 'bash', metadata: {} } });
    await flush();
    expect(evaluatePermission).not.toHaveBeenCalled();
  });
});
