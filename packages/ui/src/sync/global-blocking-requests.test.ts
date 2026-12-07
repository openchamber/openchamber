import { beforeEach, describe, expect, test } from 'bun:test';
import type { SyncEvent } from '@/lib/opencode/events';
import {
  applyGlobalBlockingRequestEvents,
  applyWaitingPageEvent,
  resetGlobalBlockingRequests,
  readHostBlockingRequestsSnapshot,
  settledPageKeys,
  useGlobalBlockingRequestsStore,
  type BlockingFormRequest,
  type BlockingPermissionRequest,
} from './global-blocking-requests';
import type { HostSessionStatusSnapshot } from '@/lib/opencode/session-status';
import { setSessionParentResolver } from './global-session-status';
import { resetSessionOrdering, useSessionOrderingStore } from './session-ordering';

/** A host status read whose pending map is `pending`, as the poller and mobile sheet receive it. */
const hostSnapshot = (pending: NonNullable<HostSessionStatusSnapshot['pending']>) =>
  async (): Promise<HostSessionStatusSnapshot> => ({ sessions: {}, pending, serverTime: 0 });

const permission = (id: string, sessionID: string): BlockingPermissionRequest => ({
  id, sessionID, action: 'bash', resources: ['rm *'],
});
const form = (id: string, sessionID: string): BlockingFormRequest => ({ id, sessionID, title: 'Pick one' });
const permissionAsked = (request: BlockingPermissionRequest): SyncEvent => ({ type: 'permission.asked', properties: request });
const formCreated = (request: BlockingFormRequest): SyncEvent => ({
  type: 'form.created',
  properties: { form: { ...request, fields: [{ key: 'answer', type: 'boolean' }] } },
});
const bySession = () => useGlobalBlockingRequestsStore.getState().bySession;

beforeEach(() => resetGlobalBlockingRequests());

describe('global blocking requests index', () => {
  test('keeps a waiting page beside the session\'s forms until the server says it stopped waiting', () => {
    const noDirectory = () => null;
    applyGlobalBlockingRequestEvents('/far', [formCreated(form('q1', 's1'))]);
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 's1', directory: '/far/', page: { id: 'call_1', title: 'Pick a layout' } } }, noDirectory);

    expect(bySession().get('s1')).toEqual({ directory: '/far', permissions: [], forms: [form('q1', 's1')], pages: [{ id: 'call_1', sessionID: 's1', title: 'Pick a layout' }] });

    // Settling the form leaves the page; settling the page empties the session.
    applyGlobalBlockingRequestEvents('/far', [{ type: 'form.settled', properties: { sessionID: 's1', formID: 'q1' } }]);
    expect(bySession().get('s1')?.pages.map((page) => page.id)).toEqual(['call_1']);
    applyWaitingPageEvent({ type: 'openchamber.page-settled', properties: { sessionID: 's1', pageID: 'call_1' } }, noDirectory);
    expect(bySession().has('s1')).toBe(false);
  });

  test('places a waiting page by its session when the server names no directory, and skips one it cannot place', () => {
    const page = (sessionID: string) => ({ type: 'openchamber.page-waiting' as const, properties: { sessionID, directory: null, page: { id: 'call_1', title: 'Pick' } } });
    applyWaitingPageEvent(page('s1'), (sessionId) => (sessionId === 's1' ? '/known' : null));
    applyWaitingPageEvent(page('s2'), () => null);

    expect(bySession().get('s1')?.directory).toBe('/known');
    expect(bySession().has('s2')).toBe(false);
  });

  test('seeds waiting pages from the host', async () => {
    await readHostBlockingRequestsSnapshot(hostSnapshot({ s1: { permissions: [], forms: [], pages: [{ id: 'call_1', sessionID: 's1', title: 'Pick' }] } }), () => '/other');
    expect(bySession().get('s1')?.pages.map((page) => page.id)).toEqual(['call_1']);
  });

  test('reports a page the host snapshot settled after its end event was missed, and only that one', async () => {
    const waiting = (sessionID: string, id: string) => ({ type: 'openchamber.page-waiting' as const, properties: { sessionID, directory: '/repo', page: { id, title: 'Pick' } } });
    applyWaitingPageEvent(waiting('s1', 'call_1'), () => null);
    applyWaitingPageEvent(waiting('s1', 'call_2'), () => null);
    applyWaitingPageEvent(waiting('s2', 'call_3'), () => null);
    const before = bySession();

    await readHostBlockingRequestsSnapshot(hostSnapshot({
      s1: { permissions: [], forms: [], pages: [{ id: 'call_2', sessionID: 's1', title: 'Pick' }] },
      s2: { permissions: [], forms: [], pages: [{ id: 'call_3', sessionID: 's2', title: 'Pick' }] },
    }), () => '/repo');

    expect(settledPageKeys(before, bySession())).toEqual(['s1:call_1']);
  });

  test('tracks asks per session and settles them by request id', () => {
    applyGlobalBlockingRequestEvents('/far/', [permissionAsked(permission('p1', 's1')), formCreated(form('q1', 's1')), permissionAsked(permission('p2', 's2'))]);

    expect(bySession().get('s1')).toEqual({ directory: '/far', permissions: [permission('p1', 's1')], forms: [form('q1', 's1')], pages: [] });
    expect(bySession().get('s2')?.permissions.map((p) => p.id)).toEqual(['p2']);

    applyGlobalBlockingRequestEvents('/far', [
      { type: 'permission.replied', properties: { sessionID: 's1', requestID: 'p1' } },
      { type: 'form.settled', properties: { sessionID: 's1', formID: 'q1' } },
    ]);
    expect(bySession().has('s1')).toBe(false);
    expect(bySession().has('s2')).toBe(true);
  });

  test('a reply without a request id settles that kind for the session, and deletion clears it', () => {
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(permission('p1', 's1')), permissionAsked(permission('p2', 's1')), formCreated(form('q1', 's1'))]);
    // OpenCode may omit the request id on a reply; the reducer then settles the whole kind.
    applyGlobalBlockingRequestEvents('/far', [{ type: 'permission.replied', properties: { sessionID: 's1', requestID: '' } }]);
    expect(bySession().get('s1')?.permissions).toEqual([]);
    expect(bySession().get('s1')?.forms.map((q) => q.id)).toEqual(['q1']);

    applyGlobalBlockingRequestEvents('/far', [{ type: 'session.deleted', properties: { sessionID: 's1' } }]);
    expect(bySession().has('s1')).toBe(false);
  });

  // The tray decides whether to offer "Allow always" from this flag, so an ask
  // that carries save patterns must keep them across the index (#4698).
  test('carries the save patterns an ask arrives with, and omits them when it has none', () => {
    const savable: BlockingPermissionRequest = { id: 'p1', sessionID: 's1', action: 'bash', resources: ['git *'], save: ['git *'] };
    const oneOff: BlockingPermissionRequest = { id: 'p2', sessionID: 's2', action: 'bash', resources: ['rm *'] };
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(savable), permissionAsked(oneOff)]);

    expect(bySession().get('s1')?.permissions[0]?.save).toEqual(['git *']);
    expect(bySession().get('s2')?.permissions[0]?.save).toBeUndefined();
  });

  test('repeated and unrelated events do not publish', () => {
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(permission('p1', 's1'))]);
    const before = bySession();
    applyGlobalBlockingRequestEvents('/far', [
      { type: 'session.status', properties: { sessionID: 's1', status: { type: 'busy' } } },
      { type: 'permission.replied', properties: { sessionID: 'other', requestID: 'nope' } },
    ]);
    expect(bySession()).toBe(before);

    // OpenCode re-sends an unanswered ask; an identical repeat is a no-op.
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(permission('p1', 's1')), formCreated(form('q1', 's1'))]);
    const withForm = bySession();
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(permission('p1', 's1')), formCreated(form('q1', 's1'))]);
    expect(bySession()).toBe(withForm);
  });

  test('seeding fills missing requests, keeps live entries, never resurrects a settled one and never clears', async () => {
    applyGlobalBlockingRequestEvents('/far', [permissionAsked(permission('p1', 's1'))]);
    applyGlobalBlockingRequestEvents('/far', [{ type: 'permission.replied', properties: { sessionID: 's1', requestID: 'p1' } }]);

    await readHostBlockingRequestsSnapshot(hostSnapshot({
      s1: { permissions: [permission('p1', 's1')], forms: [], pages: [] },
      s2: { permissions: [permission('p2', 's2')], forms: [], pages: [] },
      s3: { permissions: [], forms: [], pages: [] },
    }), () => '/other');
    expect([...bySession().keys()]).toEqual(['s2']);

    // A later seed adds what the entry lacks and keeps the entry's own requests and directory.
    await readHostBlockingRequestsSnapshot(hostSnapshot({ s2: { permissions: [permission('p9', 's2')], forms: [], pages: [] } }), () => '/elsewhere');
    expect(bySession().get('s2')?.permissions.map((p) => p.id)).toEqual(['p2', 'p9']);
    expect(bySession().get('s2')?.directory).toBe('/other');
    await readHostBlockingRequestsSnapshot(hostSnapshot({}), () => '/other');
    expect(bySession().get('s2')?.permissions.map((p) => p.id)).toEqual(['p2', 'p9']);
  });

  test('a machine session takes the requests the hub still holds for it, and keeps the pages its machine owns', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'm2', directory: machine, page: { id: 'call_1', title: 'Pick' } } }, () => machine);
    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: {},
      pending: {
        m1: { permissions: [permission('p1', 'm1')], forms: [form('q1', 'm1')], pages: [] },
        m2: { permissions: [], forms: [], pages: [] },
      },
      complete: true,
      serverTime: 0,
    }), () => machine);

    expect(bySession().get('m1')).toEqual({ directory: machine, permissions: [permission('p1', 'm1')], forms: [form('q1', 'm1')], pages: [] });
    expect(bySession().get('m2')?.pages.map((page) => page.id)).toEqual(['call_1']);
  });

  test('a partial entry still takes the missing form and permission from the host, minus one settled during the read', async () => {
    applyGlobalBlockingRequestEvents('/far', [formCreated(form('q1', 's1'))]);
    await readHostBlockingRequestsSnapshot(async () => {
      applyGlobalBlockingRequestEvents('/far', [{ type: 'form.settled', properties: { sessionID: 's1', formID: 'q3' } }]);
      return {
        sessions: {},
        pending: { s1: { permissions: [permission('p1', 's1')], forms: [form('q1', 's1'), form('q2', 's1'), form('q3', 's1')], pages: [] } },
        serverTime: 1,
      };
    }, () => '/far');

    expect(bySession().get('s1')?.permissions.map((p) => p.id)).toEqual(['p1']);
    expect(bySession().get('s1')?.forms.map((f) => f.id)).toEqual(['q1', 'q2']);
  });

  test('a machine reconnect replaces its requests while keeping live asks and unrelated waits', async () => {
    const machine = 'a1b2c3d4e5f6';
    const directory = `/nodes/${machine}/repo`;
    for (const [where, id] of [[directory, 'm'], ['/repo', 'local'], ['/spaces/abcdefabcdef/repo', 'space'], ['/nodes/ffffffffffff/repo', 'other']]) {
      applyGlobalBlockingRequestEvents(where, [permissionAsked(permission(`p-${id}`, id)), formCreated(form(`q-${id}`, id))]);
    }
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory, page: { id: 'call_1', title: 'Pick' } } }, () => null);
    const before = bySession();
    await readHostBlockingRequestsSnapshot(async () => {
      applyGlobalBlockingRequestEvents(directory, [permissionAsked(permission('p-live', 'm'))]);
      return hostSnapshot({ m: { permissions: [], forms: [form('q-new', 'm')], pages: [] } })();
    }, () => null, { all: false, machines: new Set([machine]) });

    expect(bySession().get('m')?.permissions.map(({ id }) => id)).toEqual(['p-live']);
    expect(bySession().get('m')?.forms.map(({ id }) => id)).toEqual(['q-new']);
    expect(bySession().get('m')?.pages).toBe(before.get('m')?.pages);
    for (const id of ['local', 'space', 'other']) expect(bySession().get(id)).toBe(before.get(id));
  });

  test('new live requests promote the session and its parent in ordering, while duplicates and seeds do not', async () => {
    resetSessionOrdering();
    setSessionParentResolver((id) => (id === 'child' ? 'parent' : undefined));
    try {
      await readHostBlockingRequestsSnapshot(hostSnapshot({
        seeded: { permissions: [permission('p0', 'seeded')], forms: [], pages: [] },
      }), () => '/repo');
      expect(useSessionOrderingStore.getState().rankById.has('seeded')).toBe(false);

      applyGlobalBlockingRequestEvents('/repo', [permissionAsked(permission('p1', 'child'))]);
      const childRank = useSessionOrderingStore.getState().rankById.get('child') ?? 0;
      const parentRank = useSessionOrderingStore.getState().rankById.get('parent') ?? 0;
      expect(childRank).toBeGreaterThan(0);
      expect(parentRank).toBeGreaterThan(0);

      // Re-sending the same permission does not re-promote.
      applyGlobalBlockingRequestEvents('/repo', [permissionAsked(permission('p1', 'child'))]);
      expect(useSessionOrderingStore.getState().rankById.get('parent')).toBe(parentRank);

      // A new form on another session promotes it above parent.
      applyGlobalBlockingRequestEvents('/repo', [formCreated(form('q1', 'other'))]);
      expect(useSessionOrderingStore.getState().rankById.get('other') ?? 0).toBeGreaterThan(parentRank);

      // In a single batch A, B, A (all distinct requests), A keeps the newest rank above B.
      applyGlobalBlockingRequestEvents('/repo', [
        permissionAsked(permission('p2', 'a')),
        permissionAsked(permission('p3', 'b')),
        formCreated(form('q2', 'a')),
      ]);
      const rankA = useSessionOrderingStore.getState().rankById.get('a') ?? 0;
      const rankB = useSessionOrderingStore.getState().rankById.get('b') ?? 0;
      expect(rankA).toBeGreaterThan(rankB);
    } finally {
      setSessionParentResolver(() => undefined);
    }
  });
});
