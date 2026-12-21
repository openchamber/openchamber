import { beforeEach, describe, expect, jest, test } from 'bun:test';
import type { SyncEvent } from '@/lib/opencode/events';
import {
  applyGlobalBlockingRequestEvents,
  applyWaitingPageEvent,
  resetGlobalBlockingRequests,
  readHostBlockingRequestsSnapshot,
  readWaitingPages,
  replaceWaitingPages,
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
const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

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

  test('a machine session takes the pages its machine lists when the tool view connects, and a host read in flight keeps them', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    const waiting = (sessionID: string, id: string) => ({ type: 'openchamber.page-waiting' as const, properties: { sessionID, directory: machine, page: { id, title: 'Pick' } } });
    applyGlobalBlockingRequestEvents(machine, [formCreated(form('q1', 'm'))]);
    applyWaitingPageEvent(waiting('other', 'call_2'), () => machine);

    await readHostBlockingRequestsSnapshot(async () => {
      // Seen live before the stream dropped; the machine settled it in the gap.
      applyWaitingPageEvent(waiting('m', 'call_gone'), () => machine);
      replaceWaitingPages('m', machine, [{ id: 'call_1', title: 'API token' }], () => machine);
      return { sessions: {}, pending: {}, complete: true, serverTime: 0 };
    }, () => machine);

    expect(bySession().get('m')).toEqual({ directory: machine, permissions: [], forms: [form('q1', 'm')], pages: [{ id: 'call_1', sessionID: 'm', title: 'API token' }] });
    expect(bySession().get('other')?.pages.map((page) => page.id)).toEqual(['call_2']);

    replaceWaitingPages('m', machine, [], () => machine);
    expect(bySession().get('m')?.pages).toEqual([]);
  });

  test('a machine session moved to another folder on its machine still takes the machine\'s list', () => {
    const before = '/nodes/a1b2c3d4e5f6/home/me/repo';
    const after = '/nodes/a1b2c3d4e5f6/home/me/repo-worktree';
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory: before, page: { id: 'call_1', title: 'Pick' } } }, () => before);

    replaceWaitingPages('m', after, [{ id: 'call_2', title: 'API token' }], () => after);

    expect(bySession().get('m')?.pages.map((page) => page.id)).toEqual(['call_2']);
  });

  test('a machine\'s page list writes nothing for a session id the hub itself holds', () => {
    replaceWaitingPages('s', '/nodes/a1b2c3d4e5f6/home/me/repo', [{ id: 'call_machine', title: 'API token' }], () => '/home/me/repo');

    expect(bySession().has('s')).toBe(false);
  });

  test('a machine\'s page list leaves alone a local session that has the same id', () => {
    const local = '/home/me/repo';
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    applyGlobalBlockingRequestEvents(local, [permissionAsked(permission('p1', 's'))]);
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 's', directory: local, page: { id: 'call_local', title: 'Pick' } } }, () => local);
    const before = bySession().get('s');

    replaceWaitingPages('s', machine, [], () => local);
    replaceWaitingPages('s', machine, [{ id: 'call_machine', title: 'API token' }], () => local);

    expect(bySession().get('s')).toEqual(before);
  });

  test('an older machine\'s page list read late never undoes a wait that started or settled during the read', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    const live = (event: Parameters<typeof applyWaitingPageEvent>[0]) => applyWaitingPageEvent(event, () => machine);
    live({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory: machine, page: { id: 'call_old', title: 'Old' } } });

    await readWaitingPages('m', machine, async () => {
      live({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory: machine, page: { id: 'call_new', title: 'API token' } } });
      live({ type: 'openchamber.page-settled', properties: { sessionID: 'm', pageID: 'call_old' } });
      return [{ id: 'call_old', title: 'Old' }];
    }, () => machine, new AbortController().signal);

    expect(bySession().get('m')?.pages).toEqual([{ id: 'call_new', sessionID: 'm', title: 'API token' }]);
  });

  test('an older machine\'s page list that came back incomplete or failed is read again, a bounded number of times', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    jest.useFakeTimers();
    try {
      const answers: (readonly { id: string; title: string }[] | null)[] = [null, null, [{ id: 'call_1', title: 'API token' }]];
      let reads = 0;
      void readWaitingPages('m', machine, async () => {
        reads += 1;
        if (reads === 2) throw new Error('network');
        return answers[reads - 1] ?? null;
      }, () => machine, new AbortController().signal);
      await flushMicrotasks();
      expect(reads).toBe(1);
      jest.advanceTimersByTime(1_000);
      await flushMicrotasks();
      jest.advanceTimersByTime(2_000);
      await flushMicrotasks();
      expect(reads).toBe(3);
      expect(bySession().get('m')?.pages.map((page) => page.id)).toEqual(['call_1']);

      let failures = 0;
      void readWaitingPages('n', machine, async () => {
        failures += 1;
        return null;
      }, () => machine, new AbortController().signal);
      for (let second = 0; second < 300; second += 1) {
        jest.advanceTimersByTime(1_000);
        await flushMicrotasks();
      }
      expect(failures).toBe(7);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a page list read that its stream dropped writes nothing and stops reading', async () => {
    const machine = '/nodes/a1b2c3d4e5f6/home/me/repo';
    applyWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: 'm', directory: machine, page: { id: 'call_1', title: 'API token' } } }, () => machine);
    const stream = new AbortController();
    let reads = 0;

    await readWaitingPages('m', machine, async () => {
      reads += 1;
      stream.abort();
      return [];
    }, () => machine, stream.signal);

    expect(reads).toBe(1);
    expect(bySession().get('m')?.pages.map((page) => page.id)).toEqual(['call_1']);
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
