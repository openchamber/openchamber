import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { createRuntimeOpencodeClient, OpencodeApiError, opencodeClient } from '@/lib/opencode/client';
import { HostRequestError } from '@openchamber/sdk';
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import { applySessionEventToGlobalSessions } from '@/sync/session-event-router';
import { applySessionLiveWorkEvents, resetSessionLiveWork } from '@/sync/session-live-work';
import { applyGlobalBlockingRequestEvents, applyWaitingPageEvent, readHostBlockingRequestsSnapshot, resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import type { OpenCodeEvent } from '@opencode/client';
import { translateWireEvent } from '@/lib/opencode/events';
import { openGuestSession, projectSession, readGuestWorkspace, observeGuestWorkspace } from './workspace';
import { guestMay } from './capabilities';

const session = (id: string, directory: string): Session => ({
  id, directory, title: id, projectID: 'upstream', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
let manager: ChildStoreManager;
beforeEach(() => {
  manager = new ChildStoreManager();
  setSyncRefs(createRuntimeOpencodeClient({ baseUrl: 'http://localhost' }), manager, '/a');
  useProjectsStore.setState({ hasServerSnapshot: true, serverSnapshotFailed: false, projects: [
    { id: 'a', path: '/a', label: 'A', addedAt: 1 }, { id: 'b', path: '/b', label: 'B', addedAt: 1 },
  ] });
  useSessionUIStore.setState({ availableWorktreesByProject: new Map([['/b', [{ path: '/b-tree', projectDirectory: '/b', branch: 'fix', name: 'fix', label: 'fix', worktreeStatus: 'ready' }]]]), worktreeDiscoveryByProject: new Map([['/a', 'ready'], ['/b', 'ready']]) });
  useGlobalSessionsStore.getState().applySnapshot([session('a-session', '/a'), session('b-session', '/b-tree')], [], 'ready');
  useConfigStore.setState({ isConnected: true });
  // The legacy diagnostic field is not maintained by the current sync pipeline.
  useUIStore.setState({ eventStreamStatus: 'idle' });
  replaceGlobalSessionStatusById(new Map());
});
afterEach(() => {
  manager.disposeAll();
  resetSessionLiveWork();
  resetGlobalBlockingRequests();
});
const readB = () => {
  const snapshot = readGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board');
  if (snapshot.kind !== 'sessions') throw new Error('Expected sessions');
  return snapshot;
};
describe('extension workspace projection', () => {
  test('paused and partially approved extensions cannot use retained grants', () => {
    expect(guestMay({ id: 'board', name: 'Board', icon: 'window', enabled: false,
      capabilities: { requested: ['sessions'], granted: ['sessions'] } }, 'sessions')).toBe(false);
    expect(guestMay({ id: 'board', name: 'Board', icon: 'window',
      capabilities: { requested: ['sessions', 'prompt'], granted: ['sessions'] } }, 'sessions')).toBe(false);
  });
  test('uses shared topology and never starts a network read', () => {
    const fetch = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'));
    try {
      for (let i = 0; i < 100; i++) {
        const snapshot = readB();
        expect(snapshot.sessions.map((entry) => entry.id)).toEqual(['b-session']);
        expect(snapshot.sessions[0].worktree?.branch).toBe('fix');
        expect(snapshot.sessions[0].activity).toBe('unknown');
      }
      expect(fetch.mock.calls.length).toBe(0);
    } finally { fetch.mockRestore(); }
  });
  test('watching sessions before the session list loads starts the load once', async () => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    const load = spyOn(useGlobalSessionsStore.getState(), 'loadSessions').mockImplementation(async () => {
      useGlobalSessionsStore.getState().applySnapshot([session('b-session', '/b-tree')], [], 'ready');
      return { activeSessions: [session('b-session', '/b-tree')], archivedSessions: [] };
    });
    const seen: string[][] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') seen.push(next.sessions.map((entry) => entry.id));
    });
    try {
      await Promise.resolve();
      await Promise.resolve();
      expect(load).toHaveBeenCalledTimes(1);
      expect(seen.at(-1)).toEqual(['b-session']);
    } finally {
      stop();
      load.mockRestore();
    }
  });
  test('forwards the session agent to extensions and publishes changes', async () => {
    useGlobalSessionsStore.getState().applySnapshot([
      { ...session('b-session', '/b-tree'), agent: 'fixer' },
      session('a-session', '/a'),
    ], [], 'ready');
    const snapshot = readB();
    expect(snapshot.sessions.map((entry) => [entry.id, entry.agent])).toEqual([['b-session', 'fixer']]);
    const agents: (string | undefined)[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') agents.push(next.sessions[0].agent);
    });
    try {
      useGlobalSessionsStore.getState().applySnapshot([{ ...session('b-session', '/b-tree'), agent: 'review', time: { created: 1, updated: 2 } }], [], 'ready');
      await Promise.resolve();
      useGlobalSessionsStore.getState().applySnapshot([{ ...session('b-session', '/b-tree'), time: { created: 1, updated: 3 } }], [], 'ready');
      await Promise.resolve();
      expect(agents.length).toBe(3);
      expect(agents).toEqual(['fixer', 'review', undefined]);
      expect(Object.hasOwn(readB().sessions[0], 'agent')).toBe(false);
    } finally { stop(); }
  });
  for (const updated of [1, 2]) {
    test(`publishes agent patches immediately with updated timestamp ${updated}`, async () => {
      const agents: (string | undefined)[] = [];
      const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
        if (next.kind === 'sessions') agents.push(next.sessions[0].agent);
      });
      try {
        for (const agent of ['fixer', 'review']) {
          applySessionEventToGlobalSessions({
            type: 'session.patched',
            properties: { sessionID: 'b-session', patch: { agent, time: { updated } } },
          });
          await Promise.resolve();
          expect(readB().sessions[0].agent).toBe(agent);
        }
        expect(agents).toEqual([undefined, 'fixer', 'review']);
      } finally {
        stop();
        applySessionEventToGlobalSessions({ type: 'session.idle', properties: { sessionID: 'b-session' } });
      }
    });
  }
  test('a session in the project folder of a worktree belongs to the project and to that worktree', () => {
    useGlobalSessionsStore.getState().applySnapshot([
      session('b-session', '/b-tree/ai'),
      session('sibling-session', '/b-tree-other/ai'),
    ], [], 'ready');
    const [record, ...rest] = readB().sessions;
    expect(rest).toEqual([]);
    expect(record).toMatchObject({ id: 'b-session', worktree: { directory: '/b-tree', branch: 'fix' } });
  });
  test('live outcomes work with the untouched diagnostic stream field and distinguish turn outcomes', () => {
    const store = manager.ensureChild('/b-tree', { bootstrap: false });
    store.setState({ sessionStatusReady: true });
    expect(readB().sessions[0]).toMatchObject({ activity: 'idle', outcome: null });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    expect(readB().sessions[0]).toMatchObject({ activity: 'running', outcome: null });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.error', properties: { sessionID: 'b-session', error: { type: 'UnknownError', message: 'Failed' } } });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.idle', properties: { sessionID: 'b-session' } });
    expect(readB().sessions[0]).toMatchObject({ activity: 'idle', outcome: 'failed' });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.idle', properties: { sessionID: 'b-session' } });
    expect(readB().sessions[0]).toMatchObject({ activity: 'idle', outcome: 'completed' });
    useConfigStore.setState({ isConnected: false });
    expect(readB().sessions[0]).toMatchObject({ activity: 'unknown', outcome: null });
  });
  test('archive invalidation prevents old idle coverage and notifies guest subscribers', async () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    child.setState({ sessionStatusReady: true });
    const activity: string[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (snapshot) => {
      if (snapshot.kind === 'sessions') activity.push(snapshot.sessions[0].activity);
    });
    try {
      expect(activity).toEqual(['idle']);
      child.setState({ sessionStatusInvalidated: { 'b-session': true } });
      await Promise.resolve();
      expect(readB().sessions[0]).toMatchObject({ activity: 'unknown', outcome: null });
      expect(activity).toEqual(['idle', 'unknown']);
      child.setState({ sessionStatusInvalidated: {} });
      await Promise.resolve();
      expect(activity).toEqual(['idle', 'unknown', 'idle']);
    } finally { stop(); }
  });
  test('worktree loading and errors retain data, and unrelated part updates do not publish', async () => {
    const snapshots: number[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', () => snapshots.push(1));
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    await Promise.resolve();
    const baseline = snapshots.length;
    for (let i = 0; i < 100; i++) child.setState({ part: {} });
    await Promise.resolve();
    expect(snapshots.length).toBe(baseline);
    useSessionUIStore.setState({ worktreeDiscoveryByProject: new Map([['/b', 'error']]) });
    expect(readB()).toMatchObject({ state: 'error', sessions: [{ id: 'b-session' }] });
    await Promise.resolve();
    expect(snapshots.length).toBe(baseline + 1);
    stop();
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    await Promise.resolve();
    expect(snapshots.length).toBe(baseline + 1);
  });
  test('links show every thread on the session, whoever linked it, without another extension data', () => {
    useGlobalSessionsStore.getState().applySnapshot([{ ...session('b-session', '/b-tree'), metadata: { openchamber: { linked_issues: [
      { id: 'link:https://gitlab.com/g/r/-/merge_requests/4', kind: 'external', thread: 'change', identifier: '!4', title: 'Agent MR', url: 'https://gitlab.com/g/r/-/merge_requests/4', linkedAt: 2 },
      { id: 'openchamber/openchamber#7', number: 7, kind: 'issue', title: 'User issue', url: 'https://github.com/openchamber/openchamber/issues/7', linkedAt: 3 },
      { id: 'guest:other:X-1', kind: 'guest', providerId: 'other', identifier: 'X-1', title: 'Other card', url: 'https://other.example/X-1', data: { secret: true }, linkedAt: 4 },
      { id: 'guest:board:B-2', kind: 'guest', providerId: 'board', identifier: 'B-2', title: 'Own card', url: 'https://board.example/B-2', data: { column: 'todo' }, linkedAt: 5 },
    ] } } }], [], 'ready');

    const [record] = readB().sessions;
    expect(record.items).toEqual([{ id: 'B-2', data: { column: 'todo' } }]);
    expect(record.links).toEqual([
      { title: 'Agent MR', url: 'https://gitlab.com/g/r/-/merge_requests/4', kind: 'change', linkedAt: 2 },
      { title: 'User issue', url: 'https://github.com/openchamber/openchamber/issues/7', kind: 'issue', linkedAt: 3 },
      { title: 'Other card', url: 'https://other.example/X-1', kind: 'issue', linkedAt: 4 },
      { title: 'Own card', url: 'https://board.example/B-2', kind: 'issue', linkedAt: 5 },
    ]);
  });
  test('in work follows the session metadata and the In work setting, and publishes the toggle', async () => {
    useUIStore.setState({ sessionWorkEnabled: true });
    useGlobalSessionsStore.getState().applySnapshot([
      { ...session('b-session', '/b-tree'), metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } } },
      { ...session('b-done', '/b-tree'), metadata: { openchamber: { work: { state: 'done', doneAt: 2 } } } },
      session('b-plain', '/b-tree'),
      { ...session('b-sub', '/b-tree'), parentID: 'b-session', metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } } },
    ], [{ ...session('b-archived', '/b-tree'), time: { created: 1, updated: 1, archived: 3 }, metadata: { openchamber: { work: { state: 'open', openedAt: 1 } } } }], 'ready');
    const inWork = () => Object.fromEntries(readB().sessions.map((entry) => [entry.id, entry.inWork]));
    expect(inWork()).toEqual({ 'b-session': true, 'b-done': false, 'b-plain': false, 'b-sub': false, 'b-archived': false });
    const seen: boolean[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') seen.push(next.sessions.some((entry) => entry.inWork));
    });
    try {
      useUIStore.setState({ sessionWorkEnabled: false });
      await Promise.resolve();
      expect(inWork()).toEqual({ 'b-session': false, 'b-done': false, 'b-plain': false, 'b-sub': false, 'b-archived': false });
      expect(seen).toEqual([true, false]);
    } finally {
      stop();
      useUIStore.setState({ sessionWorkEnabled: true });
    }
  });
  test('unread follows the idle and viewed marks, and a view publishes', async () => {
    const turned = { ...session('b-session', '/b-tree'), time: { created: 1, updated: 2, idle: 5 } };
    useGlobalSessionsStore.getState().applySnapshot([turned, { ...session('b-seen', '/b-tree'), time: { created: 1, updated: 2, idle: 5, viewed: 5 } }], [], 'ready');
    expect(Object.fromEntries(readB().sessions.map((entry) => [entry.id, entry.unread]))).toEqual({ 'b-session': true, 'b-seen': false });
    const seen: boolean[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') seen.push(next.sessions.find((entry) => entry.id === 'b-session')?.unread ?? false);
    });
    try {
      useGlobalSessionsStore.getState().upsertSession({ ...turned, time: { ...turned.time, viewed: 5 } });
      await Promise.resolve();
      expect(seen).toEqual([true, false]);
    } finally { stop(); }
  });
  test('blocking requests and retries expose state without conversation data', () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'retry', attempt: 1, message: 'Wait', next: 1 } } });
    expect(readB().sessions[0].activity).toBe('retrying');
    child.setState({ permission: { 'b-session': [{ id: 'permission', sessionID: 'b-session', action: 'bash', resources: [] }] } });
    expect(readB().sessions[0].activity).toBe('waiting-permission');
    // v2's typed forms replaced the v1 question tool; the public activity value is unchanged.
    child.setState({ permission: {}, form: { 'b-session': [{ id: 'form', sessionID: 'b-session', title: 'Pick one', fields: [{ key: 'answer', type: 'boolean' }] }] } });
    expect(readB().sessions[0].activity).toBe('waiting-question');
    expect('messages' in readB().sessions[0]).toBe(false);
  });
  test('a session already waiting on a host form reports it before any live event', async () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    expect(readB().sessions[0].activity).toBe('running');

    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: { 'b-session': { status: 'busy', lastUpdateAt: 1 } },
      pending: { 'b-session': { permissions: [], forms: [{ id: 'form_1', sessionID: 'b-session', title: 'Pick one' }], pages: [] } },
      serverTime: 2,
    }), () => '/b-tree');

    // The child store is filled by live events only, so a page load leaves it empty.
    expect(child.getState().form['b-session']).toBeUndefined();
    expect(child.getState().permission['b-session']).toBeUndefined();
    expect(readB().sessions[0].activity).toBe('waiting-question');
  });
  test('a host permission the child store never saw reports waiting-permission', async () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: { 'b-session': { status: 'busy', lastUpdateAt: 1 } },
      pending: { 'b-session': { permissions: [{ id: 'permission_1', sessionID: 'b-session', action: 'bash', resources: ['rm *'] }], forms: [], pages: [] } },
      serverTime: 2,
    }), () => '/b-tree');
    expect(child.getState().permission['b-session']).toBeUndefined();
    expect(readB().sessions[0].activity).toBe('waiting-permission');
  });
  test('a session the index already holds a form for picks up the host\'s permission before its store covers it', async () => {
    manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    applyGlobalBlockingRequestEvents('/b-tree', [{ type: 'form.created', properties: { form: { id: 'form_1', sessionID: 'b-session', title: 'Pick one', fields: [{ key: 'answer', type: 'boolean' }] } } }]);
    expect(readB().sessions[0].activity).toBe('waiting-question');

    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: { 'b-session': { status: 'busy', lastUpdateAt: 1 } },
      pending: { 'b-session': { permissions: [{ id: 'permission_1', sessionID: 'b-session', action: 'bash', resources: ['rm *'] }], forms: [{ id: 'form_1', sessionID: 'b-session', title: 'Pick one' }], pages: [] } },
      serverTime: 2,
    }), () => '/b-tree');
    expect(readB().sessions[0].activity).toBe('waiting-permission');
  });
  test('a bootstrapped directory store answers for its sessions and ignores a stale index request', async () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    child.setState({ status: 'complete', requestCoverage: new Set(['b-session']) });
    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: { 'b-session': { status: 'busy', lastUpdateAt: 1 } },
      pending: { 'b-session': { permissions: [{ id: 'stale_permission', sessionID: 'b-session', action: 'bash', resources: ['rm *'] }], forms: [{ id: 'stale_form', sessionID: 'b-session', title: 'Pick one' }], pages: [] } },
      serverTime: 2,
    }), () => '/b-tree');

    expect(child.getState().status).toBe('complete');
    expect(child.getState().requestCoverage?.has('b-session')).toBe(true);
    expect(useGlobalBlockingRequestsStore.getState().bySession.get('b-session')?.permissions).toHaveLength(1);
    expect(readB().sessions[0].activity).toBe('running');
  });
  test('a session with nothing pending stays running rather than waiting', async () => {
    const child = manager.ensureChild('/b-tree', { bootstrap: false });
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: { 'b-session': { status: 'busy', lastUpdateAt: 1 } },
      pending: { 'b-session': { permissions: [], forms: [], pages: [] } },
      serverTime: 2,
    }), () => '/b-tree');
    expect(child.getState().form['b-session']).toBeUndefined();
    expect(child.getState().permission['b-session']).toBeUndefined();
    expect(readB().sessions[0].activity).toBe('running');
  });
  test('a turn waiting on an answer page reads as waiting-question until the page settles, and publishes both', async () => {
    applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
    const seen: string[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') seen.push(next.sessions[0].activity);
    });
    try {
      applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'b-session', directory: '/b-tree', page: { id: 'call_1', title: 'Pick a layout' } } }, () => null);
      await Promise.resolve();
      applyWaitingPageEvent({ type: 'openchamber.page-settled', properties: { sessionID: 'b-session', pageID: 'call_1' } }, () => null);
      await Promise.resolve();
      expect(seen).toEqual(['running', 'waiting-question', 'running']);
    } finally { stop(); }
  });
  test('the running tool shows its path relative to the session, only while the session runs, and publishes', async () => {
    const wire = { id: 'evt', created: 1, location: { directory: '/b-tree' } };
    const durable = { aggregateID: 'b-session', seq: 1, version: 1 as const };
    const call = (id: string, name: string, input: Record<string, string>) => {
      const events: OpenCodeEvent[] = [
        { ...wire, type: 'session.tool.input.started', durable, data: { sessionID: 'b-session', assistantMessageID: 'msg', id, name } },
        { ...wire, type: 'session.tool.called', durable, data: { sessionID: 'b-session', assistantMessageID: 'msg', id, input, executed: true } },
      ];
      applySessionLiveWorkEvents(events.flatMap(translateWireEvent));
    };
    const tools: unknown[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') tools.push(next.sessions[0].tool);
    });
    try {
      applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'busy' } } });
      call('1', 'edit', { path: '/b-tree/src/layout.ts' });
      await Promise.resolve();
      expect(readB().sessions[0].tool).toEqual({ name: 'edit', target: 'src/layout.ts' });
      // Outside the session's folder only the name shows, however the path is written.
      call('2', 'read', { filePath: '/etc/hosts' });
      expect(readB().sessions[0].tool).toEqual({ name: 'read', target: 'hosts' });
      call('3', 'read', { filePath: '../private/secrets/key.pem' });
      expect(readB().sessions[0].tool).toEqual({ name: 'read', target: 'key.pem' });
      call('4', 'read', { filePath: '/b-tree/../private/key.pem' });
      expect(readB().sessions[0].tool).toEqual({ name: 'read', target: 'key.pem' });
      call('5', 'read', { filePath: 'src/./page/../main.ts' });
      expect(readB().sessions[0].tool).toEqual({ name: 'read', target: 'src/main.ts' });
      // The status says idle: a call still in the index is not shown.
      applyGlobalSessionStatusEvent('/b-tree', { type: 'session.status', properties: { sessionID: 'b-session', status: { type: 'idle' } } });
      expect(readB().sessions[0].tool).toBeNull();
      await Promise.resolve();
      expect(tools.at(-1)).toBeNull();
      expect(tools.some((entry) => JSON.stringify(entry) === JSON.stringify({ name: 'edit', target: 'src/layout.ts' }))).toBe(true);
    } finally { stop(); }
  });
  test('publishes a running session\'s token totals before idle without republishing the global list', async () => {
    expect(readB().sessions[0].tokens).toBeNull();
    const seen: unknown[] = [];
    const stop = observeGuestWorkspace({ kind: 'sessions', projectId: 'b' }, 'board', (next) => {
      if (next.kind === 'sessions') seen.push(next.sessions[0].tokens);
    });
    const listBefore = useGlobalSessionsStore.getState().activeSessions;
    try {
      applySessionEventToGlobalSessions({ type: 'session.patched', properties: { sessionID: 'b-session', patch: {
        tokens: { input: 200, output: 50, reasoning: 30, cache: { read: 700, write: 100 } }, time: { updated: 2 },
      } } });
      await Promise.resolve();
      const totals = { prompt: 1000, output: 50, reasoning: 30, cacheRead: 700, cacheWrite: 100, cacheHitPercent: 70 };
      expect(useGlobalSessionsStore.getState().activeSessions).toBe(listBefore);
      expect(readB().sessions[0].tokens).toEqual(totals);
      expect(seen).toEqual([null, totals]);
    } finally {
      stop();
      applySessionEventToGlobalSessions({ type: 'session.idle', properties: { sessionID: 'b-session' } });
    }
  });

  test('context fill is the latest step against the session model window, unknown after a compaction', () => {
    const wire = { id: 'evt', created: 1, location: { directory: '/b-tree' } };
    const durable = { aggregateID: 'b-session', seq: 1, version: 1 as const };
    // SAFETY: the projection reads only `id`, `models[].id` and `models[].limit` of a provider.
    useConfigStore.setState({ providers: [{ id: 'acme', name: 'Acme', models: [{ id: 'big', name: 'Big', limit: { context: 400_000, output: 32_000 } }] }] as never });
    useGlobalSessionsStore.getState().applySnapshot([{ ...session('b-session', '/b-tree'), model: { providerID: 'acme', id: 'big' } }], [], 'ready');
    expect(readB().sessions[0].context).toBeNull();
    applySessionLiveWorkEvents(translateWireEvent({
      ...wire, type: 'session.step.ended', durable,
      data: { sessionID: 'b-session', assistantMessageID: 'msg', finish: 'stop', cost: 0, tokens: { input: 100_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } },
    }));
    expect(readB().sessions[0].context).toEqual({ tokens: 100_000, limit: 400_000 });
    // A model the provider list does not know has no window to measure against.
    useConfigStore.setState({ providers: [] });
    expect(readB().sessions[0].context).toEqual({ tokens: 100_000, limit: null });
    applySessionLiveWorkEvents(translateWireEvent({ ...wire, type: 'session.compaction.ended', durable, data: { sessionID: 'b-session', reason: 'auto', text: 'summary' } }));
    expect(readB().sessions[0].context).toBeNull();
  });

  test('a machine panel key stays separate from the local guest with the same id, while legacy raw links stay readable on their machine', () => {
    const nodeId = 'abcdef123456';
    const panel = `node:${nodeId}:desk`;
    const linked = (providerId: string) => ({
      ...session('linked', '/repo'),
      metadata: { openchamber: { linked_issues: [
        { id: `guest:${providerId}:T1`, kind: 'guest', providerId, identifier: 'T1', title: 'Ticket', url: 'https://example.org/T1', linkedAt: 1 },
      ] } },
    });
    const worktrees = new Map();
    expect(projectSession(linked(panel), 'p', 'desk', worktrees).items).toEqual([]);
    expect(projectSession(linked(panel), 'p', 'desk', worktrees, nodeId).items).toEqual([{ id: 'T1' }]);
    expect(projectSession(linked('desk'), 'p', 'desk', worktrees).items).toEqual([{ id: 'T1' }]);
    expect(projectSession(linked('desk'), 'p', 'desk', worktrees, nodeId).items).toEqual([{ id: 'T1' }]);
    expect(projectSession(linked(panel), 'p', 'desk', worktrees, 'ffffffffffff').items).toEqual([]);
  });
});

describe('openGuestSession unlisted fallback', () => {
  test('fetches and opens an unlisted session that exists on the server', async () => {
    const remote = session('unlisted-worktree-session', '/b-tree');
    const getUnscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockResolvedValue(remote);
    const setCurrent = spyOn(useSessionUIStore.getState(), 'setCurrentSession').mockResolvedValue(undefined);
    try {
      await openGuestSession(remote.id);
      expect(getUnscoped.mock.calls).toEqual([[remote.id]]);
      expect(useGlobalSessionsStore.getState().entityById.get(remote.id)?.directory).toBe('/b-tree');
      expect(setCurrent.mock.calls).toEqual([[remote.id, '/b-tree']]);
    } finally {
      setCurrent.mockRestore();
      getUnscoped.mockRestore();
    }
  });

  test('rejects with NO_SESSION when the server does not have the session', async () => {
    const getUnscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockRejectedValue(
      new OpencodeApiError('session.get', 'Session not found', { status: 404 }),
    );
    try {
      const error = await openGuestSession('missing-session').then(() => null, (cause: unknown) => cause);
      expect(error).toBeInstanceOf(HostRequestError);
      expect(error instanceof HostRequestError ? error.code : null).toBe('NO_SESSION');
    } finally {
      getUnscoped.mockRestore();
    }
  });

  test('rejects with HOST_UNAVAILABLE on non-404 server lookup failures', async () => {
    const getUnscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockRejectedValue(
      new OpencodeApiError('session.get', 'Internal error', { status: 500 }),
    );
    try {
      const error = await openGuestSession('error-session').then(() => null, (cause: unknown) => cause);
      expect(error).toBeInstanceOf(HostRequestError);
      expect(error instanceof HostRequestError ? error.code : null).toBe('HOST_UNAVAILABLE');
    } finally {
      getUnscoped.mockRestore();
    }
  });
});
