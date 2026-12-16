import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSessionRuntime } from './session-runtime.js';
import { createNodeStatusReader } from '../node-self/status.js';
import { createDesktopUpdateActiveSessionReadiness } from '../desktop-update-idle-status.js';

describe('session runtime', () => {
  const runtimes = [];

  afterEach(() => {
    for (const runtime of runtimes) {
      runtime.dispose();
    }
    runtimes.length = 0;
  });

  it('keeps a downstream busy session out of this machine’s slot admission', async () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    runtime.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: 'ses_remote', status: { type: 'busy' } } }, { spaceId: 'machine' });
    const slots = createNodeStatusReader({
      readServerId: async () => 'hub', readName: () => 'Hub', version: '1', platform: 'linux',
      readSlotSetting: async () => 1, machine: () => ({ cores: 2, totalMemoryBytes: 1 }),
      readSessionStates: () => runtime.getSessionStateSnapshot(true),
      readSessionParent: async (id) => { if (id === 'ses_remote') throw new Error('not here'); return null; },
      readModels: async () => [],
    });
    expect(runtime.getSessionStateSnapshot().ses_remote.status).toBe('busy');
    expect(runtime.hasRunnableSession()).toBe(false);
    const confirmedAt = runtime.getSessionStateSnapshot().ses_remote.lastUpdateAt + 1;
    expect(runtime.confirmRemoteStatus('machine', 'ses_remote', 'busy', confirmedAt)).toBe(true);
    expect(runtime.getSessionStateSnapshot().ses_remote.lastUpdateAt).toBe(confirmedAt);
    expect(runtime.confirmRemoteStatus('machine', 'ses_remote', 'idle', confirmedAt - 1)).toBe(true);
    expect(runtime.confirmRemoteStatus('machine', 'ses_remote', 'idle', confirmedAt + 1)).toBe(false);
    const reserved = await slots.reserveSlot();
    reserved.bind('ses_local');
    runtime.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: 'ses_local', status: { type: 'busy' } } });
    expect(runtime.hasRunnableSession()).toBe(true);
    expect(await slots.readSlots()).toEqual({ total: 1, busy: 1, free: 0 });
  });

  it('keeps pending permission requests and forms until they are answered', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    const permission = { id: 'perm-1', sessionID: 'session-1', action: 'bash', resources: ['rm *'], metadata: {} };
    const form = { id: 'form-1', sessionID: 'session-2', title: 'Pick one', fields: {} };

    runtime.adoptRunningSessions(['session-1', 'session-2'], Date.now());
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: permission });
    expect(runtime.hasRunnableSession()).toBe(true);
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: permission });
    runtime.processOpenCodeSsePayload({ type: 'form.created', properties: { sessionID: 'session-2', form } });
    expect(runtime.hasRunnableSession()).toBe(false);
    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({
      'session-1': { permissions: [permission], forms: [], pages: [] },
      'session-2': { permissions: [], forms: [form], pages: [] },
    });

    runtime.processOpenCodeSsePayload({ type: 'permission.replied', properties: { sessionID: 'session-1', requestID: 'perm-1' } });
    expect(runtime.hasRunnableSession()).toBe(true);
    runtime.processOpenCodeSsePayload({ type: 'form.settled', properties: { sessionID: 'session-2' } });
    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({});
  });

  it.each(['permissions', 'forms'])('reconciles %s asked and answered while the connection was down', async (kind) => {
    const runtime = createSessionRuntime({ writeSseEvent() {}, getNotificationClients: () => [] });
    runtimes.push(runtime);
    const sessionID = 'ses_local';
    runtime.adoptRunningSessions([sessionID], Date.now());
    runtime.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: 'ses_remote', status: { type: 'busy' } } }, { spaceId: 'machine' });
    const request = { id: 'request', sessionID };
    const read = vi.fn().mockResolvedValue(new Map([[sessionID, { permissions: [], forms: [], [kind]: [request] }]]));
    const signal = new AbortController().signal;
    expect(await runtime.reconcileLocalPendingRequests(read, signal)).toEqual(new Set());
    expect(read.mock.calls[0][0]).toEqual([sessionID]);
    expect(runtime.hasRunnableSession()).toBe(false);
    expect(runtime.getPendingBlockingRequestsSnapshot()[sessionID][kind]).toEqual([request]);

    read.mockResolvedValue(new Map([[sessionID, { permissions: [], forms: [] }]]));
    expect(await runtime.reconcileLocalPendingRequests(read, signal)).toEqual(new Set());
    expect(runtime.hasRunnableSession()).toBe(true);
    expect(runtime.getPendingBlockingRequestsSnapshot()[sessionID]).toBeUndefined();
  });

  it('keeps live replies and waiting pages when an older pending read returns', async () => {
    const runtime = createSessionRuntime({ writeSseEvent() {}, getNotificationClients: () => [] });
    runtimes.push(runtime);
    const sessionID = 'ses_local';
    runtime.adoptRunningSessions([sessionID], Date.now());
    const pending = Promise.withResolvers();
    const read = runtime.reconcileLocalPendingRequests(() => pending.promise, new AbortController().signal);
    runtime.processOpenCodeSsePayload({ type: 'permission.replied', properties: { sessionID, requestID: 'answered' } });
    runtime.trackWaitingPage({ type: 'waiting', sessionId: sessionID, callId: 'page', title: 'Review' });
    pending.resolve(new Map([[sessionID, { permissions: [{ id: 'answered', sessionID }], forms: [] }]]));
    expect(await read).toEqual(new Set());
    expect(runtime.getPendingBlockingRequestsSnapshot()[sessionID].permissions).toEqual([]);
    expect(runtime.hasRunnableSession()).toBe(false);
    runtime.trackWaitingPage({ type: 'settled', sessionId: sessionID, callId: 'page' });
    expect(runtime.hasRunnableSession()).toBe(true);
  });

  it('clears an answered form after a missed idle and preserves a form created during reconciliation', async () => {
    const runtime = createSessionRuntime({ writeSseEvent() {}, getNotificationClients: () => [] });
    runtimes.push(runtime);
    const former = 'ses_finished';
    const live = 'ses_waiting';
    const form = (id, sessionID) => ({ type: 'form.created', properties: { form: { id, sessionID } } });
    runtime.adoptRunningSessions([former, live], Date.now());
    runtime.processOpenCodeSsePayload(form('answered', former));
    runtime.processOpenCodeSsePayload(form('previous', live));
    runtime.processOpenCodeSsePayload(form('remote', 'ses_remote'), { spaceId: 'machine' });
    runtime.adoptRunningSessions([], Date.now() + 1);
    expect(runtime.hasRunnableSession()).toBe(false);

    const pending = Promise.withResolvers();
    const request = vi.fn(() => pending.promise);
    const signal = new AbortController().signal;
    const read = runtime.reconcileLocalPendingRequests(request, signal);
    expect(request.mock.calls).toEqual([[[former, live], signal, new Set([former, live])]]);
    runtime.processOpenCodeSsePayload(form('live', live));
    pending.resolve(new Map([[former, { permissions: [], forms: [] }], [live, { permissions: [], forms: [] }]]));
    expect(await read).toEqual(new Set());
    expect(runtime.getPendingBlockingRequestsSnapshot()[former]).toBeUndefined();
    expect(runtime.getPendingBlockingRequestsSnapshot()[live].forms).toEqual([{ id: 'live', sessionID: live }]);
    runtime.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: former, status: { type: 'busy' } } });
    expect(runtime.hasRunnableSession()).toBe(true);
  });

  it('knows a downstream session from its first pending request or context reading, before any status', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'perm-1', sessionID: 'remote-perm' } }, { spaceId: 'a1b2c3d4e5f6' });
    runtime.processOpenCodeSsePayload({ type: 'form.created', properties: { form: { id: 'form-1', sessionID: 'remote-form' } } }, { spaceId: 'a1b2c3d4e5f6' });
    runtime.processOpenCodeSsePayload({ type: 'message.updated', properties: { info: { sessionID: 'remote-context', role: 'assistant', tokens: { input: 10, output: 1 } } } }, { spaceId: 'a1b2c3d4e5f6' });
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'perm-2', sessionID: 'own' } });
    expect(['remote-perm', 'remote-form', 'remote-context', 'own'].map(runtime.isRemoteSession)).toEqual([true, true, true, false]);
  });

  it('takes a machine\'s own pending list as its truth on reconnect and keeps what was asked during the read', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    const machine = 'a1b2c3d4e5f6';
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'answered-there', sessionID: 'ses_m' } }, { spaceId: machine });
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'other-machine', sessionID: 'ses_o' } }, { spaceId: 'ffffffffffff' });
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'hub-own', sessionID: 'ses_h' } });
    const readStartedAt = Date.now() + 1;
    vi.useFakeTimers({ now: readStartedAt + 5 });
    try {
      runtime.processOpenCodeSsePayload({ type: 'form.created', properties: { form: { id: 'asked-meanwhile', sessionID: 'ses_m' } } }, { spaceId: machine });
    } finally {
      vi.useRealTimers();
    }

    runtime.replaceRemotePendingRequests(machine, {
      ses_m: { permissions: [], forms: [] },
      ses_new: { permissions: [{ id: 'asked-while-away', sessionID: 'ses_new', action: 'bash' }], forms: [] },
    }, readStartedAt);

    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({
      ses_m: { permissions: [], forms: [{ id: 'asked-meanwhile', sessionID: 'ses_m' }], pages: [] },
      ses_o: { permissions: [{ id: 'other-machine', sessionID: 'ses_o' }], forms: [], pages: [] },
      ses_h: { permissions: [{ id: 'hub-own', sessionID: 'ses_h' }], forms: [], pages: [] },
      ses_new: { permissions: [{ id: 'asked-while-away', sessionID: 'ses_new', action: 'bash' }], forms: [], pages: [] },
    });
    expect(runtime.isRemoteSession('ses_new')).toBe(true);
  });

  it('keeps each session\'s latest context reading, unknown after a compaction, and drops a deleted session', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    const step = (sessionID, tokens) => runtime.processOpenCodeSsePayload({
      type: 'message.updated',
      properties: { sessionID, info: { id: `msg-${sessionID}`, sessionID, role: 'assistant', tokens } },
    });

    step('session-1', { total: 52000, input: 400000, output: 900, reasoning: 0, cache: { read: 0, write: 0 } });
    step('session-2', { input: 1000, output: 200, reasoning: 0, cache: { read: 300, write: 0 } });
    step('session-3', { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
    runtime.processOpenCodeSsePayload({ type: 'message.updated', properties: { info: { id: 'msg-u', sessionID: 'session-3', role: 'user' } } });
    expect(runtime.getSessionContextSnapshot()).toEqual({
      'session-1': { state: 'measured', tokens: 52000 },
      'session-2': { state: 'measured', tokens: 1500 },
    });

    runtime.processOpenCodeSsePayload({ type: 'session.compacted', properties: { sessionID: 'session-1' } });
    runtime.processOpenCodeSsePayload({ type: 'session.deleted', properties: { sessionID: 'session-2', info: { id: 'session-2' } } });
    expect(runtime.getSessionContextSnapshot()).toEqual({ 'session-1': { state: 'compacted' } });
  });

  it('keeps a page that waits for an answer beside the session\'s forms until it stops waiting', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);

    runtime.trackWaitingPage({ type: 'waiting', sessionId: 'session-1', callId: 'call-1', title: 'Pick a layout', directory: '/repo' });
    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({
      'session-1': { permissions: [], forms: [], pages: [{ id: 'call-1', sessionID: 'session-1', title: 'Pick a layout' }] },
    });

    runtime.trackWaitingPage({ type: 'settled', sessionId: 'session-1', callId: 'call-1' });
    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({});
  });

  it('drops a permission with its turn and keeps the session\'s other requests', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    const form = { id: 'form-1', sessionID: 'session-1', title: 'Pick one', fields: {} };
    const idle = (sessionID) => ({ type: 'session.status', properties: { sessionID, status: { type: 'idle' } } });
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'perm-1', sessionID: 'session-1', action: 'edit' } });
    runtime.processOpenCodeSsePayload({ type: 'form.created', properties: { sessionID: 'session-1', form } });
    runtime.processOpenCodeSsePayload({ type: 'permission.asked', properties: { id: 'perm-2', sessionID: 'session-2', action: 'edit' } });

    runtime.processOpenCodeSsePayload(idle('session-1'));
    expect(runtime.getPendingBlockingRequestsSnapshot()).toEqual({
      'session-1': { permissions: [], forms: [form], pages: [] },
      'session-2': { permissions: [{ id: 'perm-2', sessionID: 'session-2', action: 'edit' }], forms: [], pages: [] },
    });

    runtime.processOpenCodeSsePayload(idle('session-2'));
    expect(Object.keys(runtime.getPendingBlockingRequestsSnapshot())).toEqual(['session-1']);
  });

  it('drops deleted sessions and keeps machine requests through a local OpenCode restart', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: () => {},
    });
    runtimes.push(runtime);
    const ask = (sessionID, id, spaceId) => runtime.processOpenCodeSsePayload({
      type: 'permission.asked', properties: { id, sessionID, action: 'edit', resources: [], metadata: {} },
    }, { spaceId });

    ask('session-1', 'perm-1');
    ask('session-2', 'perm-2');
    runtime.processOpenCodeSsePayload({ type: 'session.deleted', properties: { sessionID: 'session-1', info: { id: 'session-1' } } });
    expect(Object.keys(runtime.getPendingBlockingRequestsSnapshot())).toEqual(['session-2']);

    ask('machine-session', 'perm-machine', 'a1b2c3d4e5f6');
    runtime.interruptBusySessionsAfterRestart();
    expect(Object.keys(runtime.getPendingBlockingRequestsSnapshot())).toEqual(['machine-session']);
  });

  it('broadcasts status changes through the shared broadcaster', () => {
    const events = [];
    const runtime = createSessionRuntime({
      writeSseEvent() {
        throw new Error('SSE fallback should not be used when broadcastEvent is provided');
      },
      getNotificationClients: () => new Set(),
      broadcastEvent: (payload) => {
        events.push(payload);
      },
    });
    runtimes.push(runtime);

    runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: {
        sessionID: 'session-1',
        status: {
          type: 'busy',
        },
      },
    });
    runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: {
        sessionID: 'session-1',
        status: {
          type: 'idle',
        },
      },
    });

    expect(events.filter((event) => event.type === 'openchamber:session-status')).toEqual([
      expect.objectContaining({ properties: expect.objectContaining({ sessionID: 'session-1', status: 'busy' }) }),
      expect.objectContaining({ properties: expect.objectContaining({ sessionID: 'session-1', status: 'idle' }) }),
    ]);
  });

  it('accepts legacy session.status info.type payloads', () => {
    const events = [];
    const runtime = createSessionRuntime({
      writeSseEvent() {
        throw new Error('SSE fallback should not be used when broadcastEvent is provided');
      },
      getNotificationClients: () => new Set(),
      broadcastEvent: (payload) => {
        events.push(payload);
      },
    });
    runtimes.push(runtime);

    runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: {
        sessionID: 'legacy-session-1',
        info: {
          type: 'busy',
        },
      },
    });

    expect(events).toContainEqual({
      type: 'openchamber:session-status',
      properties: expect.objectContaining({
        sessionID: 'legacy-session-1',
        status: 'busy',
      }),
    });
  });

  it('broadcasts idle activity when cooldown expires', () => {
    vi.useFakeTimers();
    const events = [];
    const runtime = createSessionRuntime({
      writeSseEvent() {
        throw new Error('SSE fallback should not be used when broadcastEvent is provided');
      },
      getNotificationClients: () => new Set(),
      broadcastEvent: (payload) => {
        events.push(payload);
      },
    });

    try {
      runtime.processOpenCodeSsePayload({
        type: 'session.status',
        properties: {
          sessionID: 'session-activity-1',
          status: {
            type: 'busy',
          },
        },
      });
      runtime.processOpenCodeSsePayload({
        type: 'session.status',
        properties: {
          sessionID: 'session-activity-1',
          status: {
            type: 'idle',
          },
        },
      });

      const activityPhases = () => events
        .filter((event) => event.type === 'openchamber:session-activity')
        .map((event) => event.properties.phase);

      expect(activityPhases()).toEqual(['busy', 'cooldown']);

      vi.advanceTimersByTime(1999);
      expect(activityPhases()).toEqual(['busy', 'cooldown']);

      vi.advanceTimersByTime(1);

      expect(activityPhases()).toEqual(['busy', 'cooldown', 'idle']);
    } finally {
      runtime.dispose();
      vi.useRealTimers();
    }
  });

  it('maintains an idempotent active session count', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent() {},
    });
    runtimes.push(runtime);
    const status = (sessionID, type) => runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: { sessionID, status: { type } },
    });

    expect(runtime.getActiveSessionCount()).toBe(0);
    status('session-1', 'busy');
    status('session-1', 'busy');
    status('session-1', 'retry');
    expect(runtime.getActiveSessionCount()).toBe(1);

    status('session-2', 'busy');
    expect(runtime.getActiveSessionCount()).toBe(2);

    status('session-1', 'idle');
    expect(runtime.getActiveSessionCount()).toBe(1);
    status('session-1', 'idle');
    expect(runtime.getActiveSessionCount()).toBe(1);

    runtime.resetAllSessionActivityToIdle();
    expect(runtime.getActiveSessionCount()).toBe(0);
  });

  it('interrupts busy sessions after restart and broadcasts terminal events once', () => {
    const events = [];
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent: (event) => events.push(event),
    });
    runtimes.push(runtime);
    const status = (sessionID, type) => runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: { sessionID, status: { type } },
    });

    status('session-busy-1', 'busy');
    status('session-busy-2', 'retry');
    status('session-busy-3', 'busy');
    status('session-idle', 'idle');
    expect(runtime.getActiveSessionCount()).toBe(3);
    events.length = 0;

    expect(runtime.interruptBusySessionsAfterRestart()).toEqual({
      sessionIds: ['session-busy-1', 'session-busy-2', 'session-busy-3'],
      autoResumeSessionIds: [],
    });

    expect(runtime.getActiveSessionCount()).toBe(0);
    expect(runtime.getSessionActivitySnapshot()).toEqual({
      'session-busy-1': { type: 'idle' },
      'session-busy-2': { type: 'idle' },
      'session-busy-3': { type: 'idle' },
      'session-idle': { type: 'idle' },
    });
    expect(runtime.getSessionStateSnapshot()).toEqual({
      'session-busy-1': expect.objectContaining({
        status: 'idle',
        metadata: expect.objectContaining({
          message: 'Interrupted by OpenCode restart',
          reason: 'opencode-restart',
        }),
      }),
      'session-busy-2': expect.objectContaining({ status: 'idle' }),
      'session-busy-3': expect.objectContaining({ status: 'idle' }),
      'session-idle': expect.objectContaining({ status: 'idle' }),
    });

    const terminalEvents = events.filter((event) => (
      event.type === 'openchamber:session-status' || event.type === 'session.error'
    ));
    expect(terminalEvents).toHaveLength(6);
    for (const sessionId of ['session-busy-1', 'session-busy-2', 'session-busy-3']) {
      expect(terminalEvents).toContainEqual({
        type: 'openchamber:session-status',
        properties: expect.objectContaining({
          sessionID: sessionId,
          status: 'idle',
        }),
      });
      expect(terminalEvents).toContainEqual({
        type: 'session.error',
        properties: {
          sessionID: sessionId,
          error: {
            name: 'MessageAbortedError',
            message: 'The running turn was interrupted when OpenCode restarted.',
          },
        },
      });
    }
    expect(terminalEvents.some((event) => event.properties.sessionID === 'session-idle')).toBe(false);

    events.length = 0;
    expect(runtime.interruptBusySessionsAfterRestart()).toEqual({ sessionIds: [], autoResumeSessionIds: [] });
    expect(events).toEqual([]);
  });

  it('restores activity when busy interrupts cooldown without timer underflow', () => {
    vi.useFakeTimers();
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent() {},
    });
    const status = (type) => runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: { sessionID: 'session-1', status: { type } },
    });

    try {
      status('busy');
      status('idle');
      expect(runtime.getActiveSessionCount()).toBe(0);

      status('retry');
      expect(runtime.getActiveSessionCount()).toBe(1);
      vi.advanceTimersByTime(2000);

      expect(runtime.getActiveSessionCount()).toBe(1);
      expect(runtime.getSessionActivitySnapshot()['session-1']).toEqual({ type: 'busy' });
    } finally {
      runtime.dispose();
      vi.useRealTimers();
    }
  });

  it('releases retained session state when disposed', () => {
    const runtime = createSessionRuntime({
      writeSseEvent() {},
      getNotificationClients: () => new Set(),
      broadcastEvent() {},
    });
    runtimes.push(runtime);

    runtime.processOpenCodeSsePayload({
      type: 'session.status',
      properties: { sessionID: 'session-1', status: { type: 'busy' } },
    });
    runtime.dispose();

    expect(runtime.getActiveSessionCount()).toBe(0);
    expect(runtime.getSessionActivitySnapshot()).toEqual({});
    expect(runtime.getSessionStateSnapshot()).toEqual({});
  });
  describe('turn starts', () => {
    const setup = (readTurnStart = null) => {
      const events = [];
      const runtime = createSessionRuntime({
        writeSseEvent() {},
        getNotificationClients: () => new Set(),
        broadcastEvent: (payload) => events.push(payload),
        readTurnStart,
      });
      runtimes.push(runtime);
      const status = (type, extra = {}) => runtime.processOpenCodeSsePayload({
        type: 'session.status',
        properties: { sessionID: 'session-1', status: { type }, ...extra },
      });
      const statusEvents = () => events.filter((event) => event.type === 'openchamber:session-status');
      return { runtime, status, statusEvents };
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('reports the start of a turn it saw begin, and keeps it once the turn ends', () => {
      const readTurnStart = vi.fn(async () => 1);
      const { runtime, status, statusEvents } = setup(readTurnStart);

      status('busy', { turnStartedAt: 5000 });
      status('busy');
      expect(statusEvents()[0].properties).toMatchObject({ status: 'busy', turnStartedAt: 5000 });
      expect(runtime.getSessionStateSnapshot()['session-1'].turnStartedAt).toBe(5000);
      expect(runtime.getRunningTurnStart('session-1')).toBe(5000);

      // A parent idling while its subagent works still reports that start.
      status('idle');
      expect(runtime.getSessionStateSnapshot()['session-1']).toMatchObject({ status: 'idle', turnStartedAt: 5000 });
      expect(runtime.getRunningTurnStart('session-1')).toBeNull();
      expect(readTurnStart).not.toHaveBeenCalled();

      status('busy', { turnStartedAt: 9000 });
      expect(runtime.getSessionStateSnapshot()['session-1'].turnStartedAt).toBe(9000);
    });

    it('reads back the start of a turn that was running before it listened, once per turn', async () => {
      const readTurnStart = vi.fn(async () => 3000);
      const { runtime, status, statusEvents } = setup(readTurnStart);

      status('busy');
      status('retry');
      // The previous turn's start is never handed out as this one's.
      expect(runtime.getSessionStateSnapshot()['session-1'].turnStartedAt).toBeUndefined();
      expect(statusEvents()[0].properties.turnStartedAt).toBeUndefined();
      await settle();

      expect(readTurnStart).toHaveBeenCalledTimes(1);
      expect(runtime.getRunningTurnStart('session-1')).toBe(3000);
      expect(statusEvents().at(-1).properties).toMatchObject({ sessionID: 'session-1', status: 'retry', turnStartedAt: 3000 });
    });

    it('drops a start read back after its turn ended', async () => {
      let resolveRead;
      const { runtime, status, statusEvents } = setup(() => new Promise((resolve) => { resolveRead = resolve; }));

      status('busy');
      await settle();
      status('idle');
      resolveRead(3000);
      await settle();

      expect(runtime.getRunningTurnStart('session-1')).toBeNull();
      expect(runtime.getSessionStateSnapshot()['session-1'].turnStartedAt).toBeUndefined();
      expect(statusEvents().every((event) => event.properties.turnStartedAt === undefined)).toBe(true);
    });

    it('leaves the start unknown when the history cannot tell it', async () => {
      const { runtime, status, statusEvents } = setup(async () => null);

      status('busy');
      await settle();

      expect(runtime.getRunningTurnStart('session-1')).toBeNull();
      expect(statusEvents()).toHaveLength(1);
    });

    it('marks sessions running at connect busy and reads their starts back', async () => {
      const readTurnStart = vi.fn(async (sessionId) => (sessionId === 'session-1' ? 3000 : 4000));
      const { runtime, status, statusEvents } = setup(readTurnStart);
      status('busy', { turnStartedAt: 4500 });

      runtime.adoptRunningSessions(['session-1', 'session-2'], Date.now() + 1);
      await settle();

      // A start seen live is not read again.
      expect(readTurnStart.mock.calls).toEqual([['session-2']]);
      expect(runtime.getSessionStateSnapshot()['session-2']).toMatchObject({ status: 'busy', turnStartedAt: 4000 });
      expect(runtime.getActiveSessionCount()).toBe(2);
      expect(statusEvents().at(-1).properties).toMatchObject({ sessionID: 'session-2', turnStartedAt: 4000 });
    });

    it('leaves a session whose turn ended while the running list was read', async () => {
      const readTurnStart = vi.fn(async () => 3000);
      const { runtime, status } = setup(readTurnStart);
      status('busy', { turnStartedAt: 5000 });
      const readAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 2));
      status('idle');

      runtime.adoptRunningSessions(['session-1'], readAt);
      await settle();

      expect(runtime.getSessionStateSnapshot()['session-1'].status).toBe('idle');
      expect(runtime.getActiveSessionCount()).toBe(0);
      expect(readTurnStart).not.toHaveBeenCalled();
    });

    it('leaves a deleted session absent when the earlier active read returns', async () => {
      const { runtime, status } = setup();
      status('busy', { turnStartedAt: 5000 });
      const active = Promise.withResolvers();
      const readiness = createDesktopUpdateActiveSessionReadiness({
        readStatuses: () => active.promise,
        isConnected: () => true,
        adoptRunning: runtime.adoptRunningSessions,
        onReconciled: () => {},
      });
      const reading = readiness.connect();
      runtime.processOpenCodeSsePayload({ type: 'session.deleted', properties: { sessionID: 'session-1' } });
      active.resolve({ 'session-1': { type: 'running' } });
      await reading;
      expect(runtime.getSessionStateSnapshot()['session-1']).toBeUndefined();
      expect(runtime.getActiveSessionCount()).toBe(0);
      expect(runtime.hasRunnableSession()).toBe(false);
    });

    it('settles a host session whose turn ended while the stream was down', async () => {
      const { runtime, status, statusEvents } = setup(vi.fn(async () => 3000));
      status('busy', { turnStartedAt: 5000 });
      runtime.processOpenCodeSsePayload({
        type: 'session.status',
        properties: { sessionID: 'session-space', status: { type: 'busy' } },
      }, { spaceId: 'a1b2c3d4e5f6' });
      // OpenCode drops a stopped turn's permission without announcing it.
      runtime.processOpenCodeSsePayload({
        type: 'permission.asked',
        properties: { id: 'perm-1', sessionID: 'session-1', action: 'bash', resources: ['rm *'], metadata: {} },
      });

      runtime.adoptRunningSessions([], Date.now() + 1);
      await settle();

      expect(runtime.getPendingBlockingRequestsSnapshot()['session-1']?.permissions ?? []).toEqual([]);
      const snapshot = runtime.getSessionStateSnapshot();
      expect(snapshot['session-1'].status).toBe('idle');
      expect(runtime.getRunningTurnStart('session-1')).toBeNull();
      const sessionEvents = statusEvents().filter((event) => event.properties.sessionID === 'session-1');
      expect(sessionEvents.at(-1).properties.status).toBe('idle');
      // The host's list never names a space's session.
      expect(snapshot['session-space'].status).toBe('busy');
      expect(runtime.getActiveSessionCount()).toBe(1);
    });

    it('keeps a session that reported busy while the running list was read', async () => {
      const { runtime, status } = setup(vi.fn(async () => 3000));
      status('busy', { turnStartedAt: 4000 });
      await new Promise((resolve) => setTimeout(resolve, 2));
      const readAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 2));
      // A new turn within the 5 s dedupe window: the repeat changes no status.
      status('busy', { turnStartedAt: 5000 });

      runtime.adoptRunningSessions([], readAt);
      await settle();

      expect(runtime.getSessionStateSnapshot()['session-1'].status).toBe('busy');
      expect(runtime.getRunningTurnStart('session-1')).toBe(5000);
    });

    it('forgets starts when the session is deleted or OpenCode restarts', () => {
      const { runtime, status } = setup();
      status('busy', { turnStartedAt: 5000 });
      runtime.processOpenCodeSsePayload({ type: 'session.deleted', properties: { sessionID: 'session-1', info: { id: 'session-1' } } });
      expect(runtime.getRunningTurnStart('session-1')).toBeNull();
      expect(runtime.hasRunnableSession()).toBe(false);

      status('busy', { turnStartedAt: 6000 });
      runtime.interruptBusySessionsAfterRestart();
      expect(runtime.getSessionStateSnapshot()['session-1'].turnStartedAt).toBeUndefined();
    });
  });
});
