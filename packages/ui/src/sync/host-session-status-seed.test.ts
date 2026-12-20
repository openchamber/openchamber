import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { opencodeClient } from '@/lib/opencode/client';
import type { HostSessionStatusSnapshot } from '@/lib/opencode/session-status';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import type { Session } from '@/lib/opencode/model';
import { learnChildSessionsWindow, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import {
  applyGlobalSessionStatusEvent,
  replaceGlobalSessionStatusById,
  setSessionParentResolver,
  useGlobalSessionStatusStore,
} from './global-session-status';
import {
  HOST_STATUS_SEED_MAX_AGE_MS,
  buildHostStatusSeedEvents,
  buildHostTurnStarts,
  reseedGlobalSessionStatusFromHost,
  BOOT_STATUS_ASK_MS,
  BOOT_STATUS_MAX_AGE_MS,
  createBootStatusSeed,
  seedGlobalSessionStatusFromHost,
  seedHostStatusWhenSessionListLoads,
} from './host-session-status-seed';
import { getIndexedParentId, subscribeChildLinks } from './session-children-window';
import { resetSessionOrdering } from './session-ordering';
import { buildSwitcherNode, collectSwitcherChildren } from '@/components/session/sidebar/shell/useSwitcherItems';
import { listedChildren } from '@/components/session/sidebar/listedChildren';
import { findBlockingRequestTarget } from './session-request-hooks';
import { selectBlockingBadgeSessions } from '@/components/session/sidebar/sessions/sessionNodeItemUtils';
import { resetSessionActivityTiming, useSessionActivityTimingStore } from './session-activity-timing';
import { applyPrWatches, resetPrWatchesForRuntimeSwitch } from './pr-watch';
import { applyExtensionWaits, resetExtensionWaitsForRuntimeSwitch } from './extension-waits';
import { applyBackgroundShellEvents, resetBackgroundShells } from './background-shells';
import { applyGlobalBlockingRequestEvents, applyWaitingPageEvent, resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } from './global-blocking-requests';

const NOW = 1_700_000_000_000;
const deferredSnapshot = () => {
  type Snapshot = Awaited<ReturnType<typeof opencodeClient.getHostSessionStatusSnapshot>>;
  let resolve!: (value: Snapshot) => void;
  const promise = new Promise<Snapshot>(complete => { resolve = complete; });
  return { promise, resolve };
};

const session = (id: string, directory: string): Session => ({
  id, directory, projectID: 'project', title: id,
  time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

describe('buildHostStatusSeedEvents', () => {
  test('adds busy and retry entries as busy, grouped by resolved directory', () => {
    const events = buildHostStatusSeedEvents({
      serverTime: NOW,
      sessions: {
        a: { status: 'busy', lastUpdateAt: NOW - 1_000 },
        b: { status: 'retry', lastUpdateAt: NOW - 1_000 },
        c: { status: 'idle', lastUpdateAt: NOW },
      },
    }, {
      isKnown: () => false,
      resolveDirectory: (id) => (id === 'a' ? '/repo' : id === 'b' ? '/other' : null),
    });

    expect([...events.keys()]).toEqual(['/repo', '/other']);
    expect(events.get('/repo')).toEqual([{
      type: 'session.status',
      properties: { sessionID: 'a', status: { type: 'busy' } },
    }]);
    expect(events.get('/other')?.[0]?.properties).toEqual({ sessionID: 'b', status: { type: 'busy' } });
  });

  test('skips sessions the client already observed, stale entries, and unresolved directories', () => {
    const events = buildHostStatusSeedEvents({
      serverTime: NOW,
      sessions: {
        known: { status: 'busy', lastUpdateAt: NOW },
        stale: { status: 'busy', lastUpdateAt: NOW - HOST_STATUS_SEED_MAX_AGE_MS - 1 },
        fresh: { status: 'busy', lastUpdateAt: NOW - HOST_STATUS_SEED_MAX_AGE_MS },
        unplaced: { status: 'busy', lastUpdateAt: NOW },
      },
    }, {
      isKnown: (id) => id === 'known',
      resolveDirectory: (id) => (id === 'unplaced' ? null : '/repo'),
    });

    expect([...events.keys()]).toEqual(['/repo']);
    expect(events.get('/repo')).toEqual([{
      type: 'session.status',
      properties: { sessionID: 'fresh', status: { type: 'busy' } },
    }]);
  });
});

describe('buildHostTurnStarts', () => {
  test('moves each start onto this device\'s clock and leaves out what does not apply here', () => {
    const before = Date.now();
    const starts = buildHostTurnStarts({
      serverTime: NOW,
      sessions: {
        running: { status: 'busy', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 },
        held: { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 5 * 60_000 },
        'running-again-here': { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 5 * 60_000 },
        unknown: { status: 'busy', lastUpdateAt: NOW },
      },
    }, (sessionId) => sessionId === 'held');

    expect([...starts.keys()]).toEqual(['running', 'held']);
    const running = starts.get('running');
    expect(running?.source).toBe('host');
    expect(running?.at).toBeGreaterThanOrEqual(before - 20 * 60_000);
    expect(running?.at).toBeLessThanOrEqual(Date.now() - 20 * 60_000);
  });
});

describe('seedGlobalSessionStatusFromHost', () => {
  let originalGetSnapshot: typeof opencodeClient.getHostSessionStatusSnapshot;
  let snapshot: Awaited<ReturnType<typeof opencodeClient.getHostSessionStatusSnapshot>>;
  let requests = 0;

  beforeEach(() => {
    resetGlobalBlockingRequests();
    resetPrWatchesForRuntimeSwitch();
    resetExtensionWaitsForRuntimeSwitch();
    resetBackgroundShells();
    replaceGlobalSessionStatusById(new Map());
    resetSessionOrdering();
    resetSessionActivityTiming();
    requests = 0;
    originalGetSnapshot = opencodeClient.getHostSessionStatusSnapshot;
    opencodeClient.getHostSessionStatusSnapshot = async () => {
      requests += 1;
      return snapshot;
    };
    useGlobalSessionsStore.getState().applySnapshot([
      session('busy-elsewhere', '/unopened'),
      session('settled-here', '/repo'),
    ], [], 'ready');
  });

  afterEach(() => {
    resetGlobalBlockingRequests();
    resetPrWatchesForRuntimeSwitch();
    resetExtensionWaitsForRuntimeSwitch();
    resetBackgroundShells();
    opencodeClient.getHostSessionStatusSnapshot = originalGetSnapshot;
    replaceGlobalSessionStatusById(new Map());
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
  });

  test('seeds an unopened directory session and never overrides a live observation', async () => {
    // A live idle arrived for this session before the host answered: the host
    // still lists it busy (its map lags), and the seed must not resurrect it.
    applyGlobalSessionStatusEvent('/repo', { type: 'session.idle', properties: { sessionID: 'settled-here' } });
    snapshot = {
      serverTime: NOW,
      sessions: {
        'busy-elsewhere': { status: 'busy', lastUpdateAt: NOW },
        'settled-here': { status: 'busy', lastUpdateAt: NOW },
      },
    };

    await seedGlobalSessionStatusFromHost();

    const state = useGlobalSessionStatusStore.getState();
    expect(state.statusById.get('busy-elsewhere')).toEqual({ status: { type: 'busy' }, directory: '/unopened' });
    expect(state.statusById.has('settled-here')).toBe(false);
    expect([...state.activeSessionIds]).toEqual(['busy-elsewhere']);
  });

  // Regression (#5259): the phone counts a turn from when it began on the host.
  test('a session it seeds busy counts from the host\'s turn start', async () => {
    snapshot = {
      serverTime: NOW,
      sessions: { 'busy-elsewhere': { status: 'busy', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 } },
    };

    const before = Date.now();
    await seedGlobalSessionStatusFromHost();

    const start = useSessionActivityTimingStore.getState().startedAt.get('busy-elsewhere');
    expect(start).toBeGreaterThanOrEqual(before - 20 * 60_000);
    expect(start).toBeLessThanOrEqual(Date.now() - 20 * 60_000);
  });

  test('a parent idling while its subagent runs counts from the parent\'s turn start', async () => {
    setSessionParentResolver((sessionId) => (sessionId === 'busy-elsewhere' ? 'settled-here' : undefined));
    snapshot = {
      serverTime: NOW,
      sessions: {
        'busy-elsewhere': { status: 'busy', lastUpdateAt: NOW, turnStartedAt: NOW - 3 * 60_000 },
        'settled-here': { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 },
      },
    };

    try {
      const before = Date.now();
      await seedGlobalSessionStatusFromHost();
      const start = useSessionActivityTimingStore.getState().startedAt.get('settled-here');
      expect(start).toBeGreaterThanOrEqual(before - 20 * 60_000);
      expect(start).toBeLessThanOrEqual(Date.now() - 20 * 60_000);
    } finally {
      setSessionParentResolver(() => undefined);
    }
  });

  test('a session waiting on a pull request skips the host\'s last turn start and counts a wake from its own', async () => {
    applyPrWatches(1, 'settled-here', [{
      sessionID: 'settled-here', directory: '/repo', url: 'https://example.test/pr/1', number: 1, title: 'PR', status: 'pending', startedAt: 1,
    }]);
    snapshot = {
      serverTime: NOW,
      sessions: { 'settled-here': { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 } },
    };

    await seedGlobalSessionStatusFromHost();
    expect(useSessionActivityTimingStore.getState().startedAt.has('settled-here')).toBe(false);

    snapshot = {
      serverTime: NOW,
      sessions: { 'settled-here': { status: 'busy', lastUpdateAt: NOW, turnStartedAt: NOW - 5_000 } },
    };
    const before = Date.now();
    await seedGlobalSessionStatusFromHost();
    const wakeStart = useSessionActivityTimingStore.getState().startedAt.get('settled-here');
    expect(wakeStart).toBeGreaterThanOrEqual(before - 5_000);
    expect(wakeStart).toBeLessThanOrEqual(Date.now() - 5_000);
  });

  test('a session waiting on an extension does not count from the host\'s last turn start', async () => {
    applyExtensionWaits(1, 'settled-here', [{
      waitId: 'timer-1', sessionID: 'settled-here', directory: '/repo', source: 'timer', extension: 'OpenChamber',
      title: 'Timer', label: null, args: { minutes: 30 }, startedAt: 1, status: 'waiting',
    }]);
    snapshot = {
      serverTime: NOW,
      sessions: { 'settled-here': { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 } },
    };

    await seedGlobalSessionStatusFromHost();
    expect(useSessionActivityTimingStore.getState().startedAt.has('settled-here')).toBe(false);
  });

  test('a passive wait does not stop a session held by a background command from counting the host\'s start', async () => {
    applyBackgroundShellEvents('/repo', [{
      type: 'shell.started',
      properties: { shell: { id: 'sh_1', sessionID: 'settled-here', command: 'sleep 300', file: '/tmp/sh_1.out', startedAt: 1 } },
    }]);
    applyPrWatches(1, 'settled-here', [{
      sessionID: 'settled-here', directory: '/repo', url: 'https://example.test/pr/1', number: 1, title: 'PR', status: 'pending', startedAt: 1,
    }]);
    snapshot = {
      serverTime: NOW,
      sessions: { 'settled-here': { status: 'idle', lastUpdateAt: NOW, turnStartedAt: NOW - 20 * 60_000 } },
    };

    await seedGlobalSessionStatusFromHost();
    expect(useSessionActivityTimingStore.getState().startedAt.has('settled-here')).toBe(true);
  });

  test('a failed fetch and an absent entry leave existing activity untouched', async () => {
    applyGlobalSessionStatusEvent('/repo', { type: 'session.status', properties: { sessionID: 'settled-here', status: { type: 'busy' } } });
    snapshot = null;
    await seedGlobalSessionStatusFromHost();
    expect(useGlobalSessionStatusStore.getState().statusById.has('settled-here')).toBe(true);

    snapshot = { serverTime: NOW, sessions: {} };
    await seedGlobalSessionStatusFromHost();
    expect(useGlobalSessionStatusStore.getState().statusById.has('settled-here')).toBe(true);
  });

  const withBootBridge = async (handOut: () => HostSessionStatusSnapshot | null, run: () => Promise<void>) => {
    const createdWindow = typeof window === 'undefined';
    if (createdWindow) Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true });
    window.__OPENCHAMBER_TAKE_BOOT_SESSION_STATUS__ = handOut;
    try {
      await run();
    } finally {
      if (createdWindow) Reflect.deleteProperty(globalThis, 'window');
      else Reflect.deleteProperty(window, '__OPENCHAMBER_TAKE_BOOT_SESSION_STATUS__');
    }
  };
  const bootSnapshot = (complete = true): HostSessionStatusSnapshot => ({
    serverTime: NOW,
    sessions: { 'busy-elsewhere': { status: 'busy', lastUpdateAt: NOW }, 'settled-here': { status: 'idle', lastUpdateAt: NOW } },
    complete,
  });
  const isBusy = (sessionId = 'busy-elsewhere') => useGlobalSessionStatusStore.getState().statusById.has(sessionId);
  const loadList = () => useGlobalSessionsStore.getState().applySnapshot([session('busy-elsewhere', '/unopened')], [], 'ready');

  const withActiveList = async (active: Record<string, { type: 'busy' }> | null, run: () => Promise<void>) => {
    const original = opencodeClient.getActiveSessionStatuses;
    opencodeClient.getActiveSessionStatuses = async () => {
      requests += 1;
      return active;
    };
    try {
      await run();
    } finally {
      opencodeClient.getActiveSessionStatuses = original;
    }
  };

  test('the desktop app\'s boot snapshot marks a running session as soon as the window knows it, without a request', async () => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    let inMain: HostSessionStatusSnapshot | null = null;
    await withBootBridge(() => {
      const taken = inMain;
      inMain = null;
      return taken;
    }, async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      boot.apply();
      inMain = bootSnapshot();
      boot.apply();
      expect(isBusy()).toBe(false);
      loadList();
      boot.apply();
      expect(useGlobalSessionStatusStore.getState().statusById.get('busy-elsewhere')).toEqual({ status: { type: 'busy' }, directory: '/unopened' });
      expect(isBusy('settled-here')).toBe(false);
      expect(requests).toBe(0);
    });
  });

  test('a session the boot snapshot marked busy that ended during launch turns idle once the list has loaded', async () => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    await withBootBridge(() => bootSnapshot(), async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      loadList();
      boot.apply();
      expect(isBusy()).toBe(true);
      await withActiveList({}, () => boot.finish());
      expect(useGlobalSessionStatusStore.getState().statusById.get('busy-elsewhere')?.status.type).not.toBe('busy');
      await withActiveList({}, () => boot.finish());
      expect(requests).toBe(1);
    });
  });

  test('a session in an isolated space keeps its boot status, since the host\'s active list does not cover spaces', async () => {
    useGlobalSessionsStore.getState().applySnapshot([session('busy-elsewhere', '/spaces/0123456789ab/repo')], [], 'ready');
    await withBootBridge(() => bootSnapshot(), async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      boot.apply();
      await withActiveList({}, () => boot.finish());
      expect(isBusy()).toBe(true);
    });
  });

  test('a seed dropped by a runtime switch stops watching status writes', async () => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    await withBootBridge(() => bootSnapshot(), async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      loadList();
      boot.apply();
      boot.dispose();
      applyGlobalSessionStatusEvent('/unopened', { type: 'session.status', properties: { sessionID: 'busy-elsewhere', status: { type: 'busy' } } });
      boot.apply();
      expect(isBusy()).toBe(true);
      expect(requests).toBe(0);
    });
  });

  test('a session still running, or one a live event touched, keeps its live status after the list loads', async () => {
    await withBootBridge(() => bootSnapshot(), async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      boot.apply();
      await withActiveList({ 'busy-elsewhere': { type: 'busy' } }, () => boot.finish());
      expect(isBusy()).toBe(true);
    });
    replaceGlobalSessionStatusById(new Map());
    await withBootBridge(() => bootSnapshot(), async () => {
      const boot = createBootStatusSeed(() => NOW, () => 0);
      boot.apply();
      applyGlobalSessionStatusEvent('/unopened', { type: 'session.status', properties: { sessionID: 'busy-elsewhere', status: { type: 'busy' } } });
      await withActiveList({}, () => boot.finish());
      expect(isBusy()).toBe(true);
    });
  });

  test('a boot snapshot is used only when complete, fresh, recent, and for sessions the window has not seen', async () => {
    loadList();
    await withBootBridge(() => bootSnapshot(false), async () => {
      createBootStatusSeed(() => NOW, () => 0).apply();
      expect(isBusy()).toBe(false);
    });
    await withBootBridge(() => bootSnapshot(), async () => {
      createBootStatusSeed(() => NOW + BOOT_STATUS_MAX_AGE_MS + 1, () => 0).apply();
      createBootStatusSeed(() => NOW - 1_000, () => 0).apply();
      expect(isBusy()).toBe(false);
    });
    await withBootBridge(() => ({ serverTime: NOW, sessions: { 'busy-elsewhere': { status: 'busy', lastUpdateAt: NOW - HOST_STATUS_SEED_MAX_AGE_MS - 1 } }, complete: true }), async () => {
      createBootStatusSeed(() => NOW, () => 0).apply();
      expect(isBusy()).toBe(false);
    });
    applyGlobalSessionStatusEvent('/unopened', { type: 'session.status', properties: { sessionID: 'busy-elsewhere', status: { type: 'idle' } } });
    await withBootBridge(() => bootSnapshot(), async () => {
      createBootStatusSeed(() => NOW, () => 0).apply();
      expect(useGlobalSessionStatusStore.getState().statusById.get('busy-elsewhere')?.status.type).not.toBe('busy');
    });
  });

  test('a boot snapshot stops being asked for or applied once the list has loaded or the wait ran out', async () => {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    let asks = 0;
    await withBootBridge(() => {
      asks += 1;
      return bootSnapshot();
    }, async () => {
      const finished = createBootStatusSeed(() => NOW, () => 0);
      await finished.finish();
      loadList();
      finished.apply();
      expect(isBusy()).toBe(false);

      let clock = 0;
      const late = createBootStatusSeed(() => NOW, () => clock);
      clock += BOOT_STATUS_ASK_MS + 1;
      const before = asks;
      late.apply();
      expect(asks).toBe(before);
    });
  });

  test('a form the stream-ready seed could not place is picked up once the session list loads', async () => {
    snapshot = {
      serverTime: NOW,
      sessions: {},
      pending: { 'late-session': { permissions: [], forms: [{ id: 'form', sessionID: 'late-session', title: 'Answer' }], pages: [] } },
    };
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    const stop = seedHostStatusWhenSessionListLoads();
    try {
      await seedGlobalSessionStatusFromHost();
      expect(useGlobalBlockingRequestsStore.getState().bySession.has('late-session')).toBe(false);

      const indexed = new Promise<void>((resolve) => {
        const unsubscribe = useGlobalBlockingRequestsStore.subscribe((state) => {
          if (!state.bySession.has('late-session')) return;
          unsubscribe();
          resolve();
        });
      });
      useGlobalSessionsStore.getState().applySnapshot([session('late-session', '/repo')], [], 'ready');
      expect(requests).toBe(2);
      await indexed;
      expect(useGlobalBlockingRequestsStore.getState().bySession.get('late-session')?.forms.map(form => form.id)).toEqual(['form']);
    } finally {
      stop();
    }
  });

  describe('a roots-only list whose unloaded child waits', () => {
    const reads: string[] = [];
    let answerIndex: () => void;
    let restores: Array<() => void>;

    const until = (done: () => boolean) => new Promise<void>((resolve) => {
      const stops: Array<() => void> = [];
      const check = () => {
        if (!done()) return;
        for (const stop of stops) stop();
        resolve();
      };
      stops.push(useGlobalSessionsStore.subscribe(check), useGlobalBlockingRequestsStore.subscribe(check));
      check();
    });
    const parentNode = () => {
      const { activeSessions, entityById } = useGlobalSessionsStore.getState();
      const parent = entityById.get('parent');
      if (!parent) throw new Error('the parent is not loaded');
      return buildSwitcherNode(parent, collectSwitcherChildren(activeSessions, (a, b) => a.id.localeCompare(b.id)), () => true);
    };
    const badge = () => findBlockingRequestTarget(selectBlockingBadgeSessions(parentNode(), false, '/repo'), 'permission');

    beforeEach(async () => {
      const previousKey = getRuntimeKey();
      reads.length = 0;
      useGlobalSessionsStore.getState().resetForRuntimeSwitch();
      switchRuntimeEndpoint({ apiBaseUrl: 'http://roots-only.test', runtimeKey: `roots-only-${Math.random()}` });
      const indexAnswer = new Promise<void>((resolve) => { answerIndex = resolve; });
      const realFetch = globalThis.fetch.bind(globalThis);
      const link = { parentID: 'parent', directory: '/repo/worktree', kind: 'workflow-agent', archived: false };
      const spies = [
        spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
          if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
          await indexAnswer;
          return Response.json({ children: { agent: link, sibling: link } });
        }),
        spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true),
        spyOn(opencodeClient, 'listSessionsPage').mockResolvedValue({ sessions: [], cursor: {} }),
        spyOn(opencodeClient, 'getSessionUnscoped').mockImplementation(async (id) => {
          reads.push(id);
          return { ...session(id, '/repo/worktree'), parentID: 'parent', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'parent' } } };
        }),
      ];
      restores = [
        ...spies.map((spy) => () => spy.mockRestore()),
        () => switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: previousKey || 'local' }),
      ];
      await learnChildSessionsWindow();
      snapshot = {
        serverTime: NOW,
        sessions: {},
        pending: { agent: { permissions: [{ id: 'permission', sessionID: 'agent', action: 'bash', resources: [] }], forms: [], pages: [] } },
      };
      getIndexedParentId('agent');
      useGlobalSessionsStore.getState().applySnapshot([session('parent', '/repo')], [], 'ready');
    });

    afterEach(() => {
      for (const restore of restores) restore();
    });

    const expectParentBadge = async () => {
      await until(() => useGlobalSessionsStore.getState().entityById.has('agent'));
      expect(badge()).toEqual({ sessionID: 'agent', directory: '/repo/worktree', reveal: { kind: 'request', requestID: 'permission' } });
      expect(listedChildren(parentNode())).toEqual([]);
      expect(reads).toEqual(['agent']);
    };

    test('marks the parent once the child index arrives after the snapshot, and a live reply clears it for good', async () => {
      await seedGlobalSessionStatusFromHost();
      expect(badge()).toBeNull();
      expect(requests).toBe(1);

      answerIndex();
      await expectParentBadge();
      expect(requests).toBe(2);

      applyGlobalBlockingRequestEvents('/repo/worktree', [{ type: 'permission.replied', properties: { sessionID: 'agent', requestID: 'permission' } }]);
      expect(badge()).toBeNull();
      await seedGlobalSessionStatusFromHost();
      expect(badge()).toBeNull();
      expect(requests).toBe(3);
    });

    test('marks the parent from the first snapshot when the child index is already loaded', async () => {
      answerIndex();
      await new Promise<void>((resolve) => {
        const stop = subscribeChildLinks(() => { stop(); resolve(); });
      });
      await seedGlobalSessionStatusFromHost();
      await expectParentBadge();
      expect(requests).toBe(1);
    });
  });

  test('a new server does not join the previous server\'s request', async () => {
    const previousKey = getRuntimeKey();
    const slow = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => slow.promise;
    const old = seedGlobalSessionStatusFromHost();
    switchRuntimeEndpoint({ apiBaseUrl: 'http://next-server.test', runtimeKey: 'next-server' });
    try {
      useGlobalSessionsStore.getState().applySnapshot([session('late-session', '/repo')], [], 'ready');
      snapshot = {
        serverTime: NOW,
        sessions: {},
        pending: { 'late-session': { permissions: [], forms: [{ id: 'form', sessionID: 'late-session', title: 'Answer' }], pages: [] } },
      };
      opencodeClient.getHostSessionStatusSnapshot = async () => {
        requests += 1;
        return snapshot;
      };
      const current = seedGlobalSessionStatusFromHost();
      slow.resolve({ serverTime: NOW, sessions: {} });
      await Promise.all([old, current]);
      expect(requests).toBe(1);
      expect(useGlobalBlockingRequestsStore.getState().bySession.get('late-session')?.forms.map(form => form.id)).toEqual(['form']);

      const slower = deferredSnapshot();
      opencodeClient.getHostSessionStatusSnapshot = () => slower.promise;
      const pending = seedGlobalSessionStatusFromHost();
      expect(seedGlobalSessionStatusFromHost()).toBe(pending);
      slower.resolve(null);
      await pending;
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: previousKey || 'local' });
    }
  });

  test('coalesces overlapping calls into one request', async () => {
    snapshot = { serverTime: NOW, sessions: {} };
    await Promise.all([seedGlobalSessionStatusFromHost(), seedGlobalSessionStatusFromHost()]);
    expect(requests).toBe(1);
    await seedGlobalSessionStatusFromHost();
    expect(requests).toBe(2);
  });

  const waitingPage = (id: string, sessionID = 'settled-here') => ({ id, sessionID, title: 'Services page binding' });
  const askPage = (id: string, sessionID = 'settled-here', directory = '/repo') => applyWaitingPageEvent({
    type: 'openchamber.page-waiting', properties: { sessionID, directory, page: waitingPage(id, sessionID) },
  }, () => null);
  const settlePage = (id: string, sessionID = 'settled-here') => applyWaitingPageEvent({
    type: 'openchamber.page-settled', properties: { sessionID, pageID: id },
  }, () => null);
  const pages = (sessionID = 'settled-here') => useGlobalBlockingRequestsStore.getState().bySession.get(sessionID)?.pages ?? [];
  const pending = (ids: string[]) => ({ permissions: [], forms: [], pages: ids.map(id => waitingPage(id)) });

  test('a delayed snapshot cannot resurrect a page settled while the request was in flight', async () => {
    const deferred = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => deferred.promise;
    askPage('answered');
    const load = seedGlobalSessionStatusFromHost();
    settlePage('answered');
    deferred.resolve({ serverTime: NOW, sessions: {}, pending: { 'settled-here': pending(['answered', 'still-waiting']) } });
    await load;

    expect(pages().map(page => page.id)).toEqual(['still-waiting']);
  });

  test('records a settled page even when its waiting event was missed', async () => {
    const deferred = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => deferred.promise;
    const load = seedGlobalSessionStatusFromHost();
    settlePage('answered');
    deferred.resolve({ serverTime: NOW, sessions: {}, pending: { 'settled-here': pending(['answered']) } });
    await load;
    expect(pages()).toEqual([]);
  });

  test('a complete empty host snapshot clears stale pages without clearing forms, permissions or space pages', async () => {
    askPage('answered');
    askPage('space-page', 'space-session', '/spaces/0123456789ab/project');
    applyGlobalBlockingRequestEvents('/repo', [
      { type: 'permission.asked', properties: { id: 'permission', sessionID: 'settled-here', action: 'bash', resources: [] } },
      { type: 'form.created', properties: { form: { id: 'form', sessionID: 'settled-here', title: 'Answer', fields: [{ key: 'answer', type: 'boolean' }] } } },
    ]);
    snapshot = { serverTime: NOW, sessions: {}, pending: {} };
    await seedGlobalSessionStatusFromHost();

    expect(pages()).toEqual([]);
    expect(pages('space-session').map(page => page.id)).toEqual(['space-page']);
    const entry = useGlobalBlockingRequestsStore.getState().bySession.get('settled-here');
    expect(entry?.permissions.map(request => request.id)).toEqual(['permission']);
    expect(entry?.forms.map(request => request.id)).toEqual(['form']);
  });

  test('a new page arriving during an empty snapshot read stays visible', async () => {
    const deferred = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => deferred.promise;
    askPage('stale');
    const load = seedGlobalSessionStatusFromHost();
    askPage('new');
    deferred.resolve({ serverTime: NOW, sessions: {}, pending: {} });
    await load;
    expect(pages().map(page => page.id)).toEqual(['new']);
  });

  test('a session deletion during the request prevents a stale page seed', async () => {
    const deferred = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => deferred.promise;
    const load = seedGlobalSessionStatusFromHost();
    applyGlobalBlockingRequestEvents('/repo', [{ type: 'session.deleted', properties: { sessionID: 'settled-here' } }]);
    deferred.resolve({ serverTime: NOW, sessions: {}, pending: { 'settled-here': pending(['answered']) } });
    await load;
    expect(pages()).toEqual([]);
  });

  test('failed or unsupported snapshots preserve waiting pages', async () => {
    askPage('waiting');
    const before = useGlobalBlockingRequestsStore.getState().bySession;
    // A server that just started answers before it has read what runs: its empty
    // pending map is not news that the page was answered.
    for (const response of [null, { serverTime: NOW, sessions: {} }, { serverTime: NOW, sessions: {}, pending: {}, complete: false }]) {
      snapshot = response;
      await seedGlobalSessionStatusFromHost();
      expect(useGlobalBlockingRequestsStore.getState().bySession).toBe(before);
    }
  });

  test('an incomplete snapshot adds the pages it knows and keeps the ones it does not list', async () => {
    askPage('waiting');
    snapshot = { serverTime: NOW, sessions: {}, pending: { 'settled-here': pending(['new']) }, complete: false };
    await seedGlobalSessionStatusFromHost();
    expect(pages().map(page => page.id)).toEqual(['waiting', 'new']);
  });

  test('a reseed asked while a read is in flight reads once more after it', async () => {
    const deferred = deferredSnapshot();
    let reads = 0;
    opencodeClient.getHostSessionStatusSnapshot = () => (++reads === 1 ? deferred.promise : Promise.resolve({ serverTime: NOW, sessions: {} }));
    const first = seedGlobalSessionStatusFromHost();
    void reseedGlobalSessionStatusFromHost();
    deferred.resolve({ serverTime: NOW, sessions: {}, complete: false });
    await first;
    await seedGlobalSessionStatusFromHost();
    expect(reads).toBe(2);
  });

  test('a reseed asked on one server is not replayed on the next', async () => {
    const previousKey = getRuntimeKey();
    const slow = deferredSnapshot();
    let reads = 0;
    opencodeClient.getHostSessionStatusSnapshot = () => (++reads === 1 ? slow.promise : Promise.resolve({ serverTime: NOW, sessions: {} }));
    const first = seedGlobalSessionStatusFromHost();
    void reseedGlobalSessionStatusFromHost();
    switchRuntimeEndpoint({ apiBaseUrl: 'http://next-server.test', runtimeKey: 'next-server' });
    try {
      slow.resolve({ serverTime: NOW, sessions: {} });
      await first;
      expect(reads).toBe(1);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: previousKey || 'local' });
    }
  });

  test('an unchanged snapshot preserves references and a reset rejects an old in-flight seed', async () => {
    askPage('waiting');
    snapshot = { serverTime: NOW, sessions: {}, pending: { 'settled-here': pending(['waiting']) } };
    const before = useGlobalBlockingRequestsStore.getState().bySession;
    await seedGlobalSessionStatusFromHost();
    expect(useGlobalBlockingRequestsStore.getState().bySession).toBe(before);

    const deferred = deferredSnapshot();
    opencodeClient.getHostSessionStatusSnapshot = () => deferred.promise;
    const load = seedGlobalSessionStatusFromHost();
    resetGlobalBlockingRequests();
    deferred.resolve(snapshot);
    await load;
    expect(pages()).toEqual([]);
  });
});
