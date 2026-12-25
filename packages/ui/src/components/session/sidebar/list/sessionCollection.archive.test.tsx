import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { useFolderPresenceStore } from '@/lib/locations/folderPresence';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { learnChildSessionsWindow, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionMultiSelectStore } from '@/stores/useSessionMultiSelectStore';
import { useSessionWarmingStore } from '@/stores/useSessionWarmingStore';
import { resetSessionOrdering } from '@/sync/session-ordering';
import { noteSessionChildEvent } from '@/sync/session-children-window';
import { SyncProvider, useDirectoryStore } from '@/sync/sync-context';
import { installHookTestDom } from '../test-utils/testDom';
import { useSessionProjectCollection } from './sessionCollection';

const CURRENT_DIRECTORY = '/workspace';
const DIRECTORY = '/project';
const KNOWN_DIRECTORIES = new Set([DIRECTORY]);
const ARCHIVED_ID = 'ses_archived';
const ACTIVE_ID = 'ses_active';
const UNKNOWN_ID = 'ses_unknown';

const createSdk = () => OpenCode.make({
  baseUrl: 'https://sync.test',
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const body = path.endsWith('/location')
      ? { directory: CURRENT_DIRECTORY, project: { id: 'project', directory: CURRENT_DIRECTORY, canonical: CURRENT_DIRECTORY } }
      : path.endsWith('/session/active') ? {}
        : { data: [] };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  },
});

const session = (id: string, updated: number, archived = false, directory = DIRECTORY): Session => ({
  id,
  projectID: 'project',
  directory,
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: archived ? { created: 1, updated, archived: updated } : { created: 1, updated },
  model: { providerID: 'anthropic', id: 'claude', variant: 'high' },
  agent: 'build',
});

type Collection = ReturnType<typeof useSessionProjectCollection>['shown'];

let directoryStore: ReturnType<typeof useDirectoryStore> | null = null;
let collection: Collection | null = null;

const Probe = ({ showOtherMachines }: { showOtherMachines: boolean }) => {
  directoryStore = useDirectoryStore(DIRECTORY, { bootstrap: false });
  collection = useSessionProjectCollection({ knownDirectories: KNOWN_DIRECTORIES, isVSCode: false, showOtherMachines, isVisible: false, searchActive: false, projectSortOrder: 'manual' }).shown;
  return null;
};

const collectionIds = (key: 'sessions' | 'rootSessions' | 'orderedSessions'): string[] => (
  collection?.[key].map((entry) => entry.id) ?? []
);

describe('useSessionProjectCollection archive coverage', () => {
  let dom: ReturnType<typeof installHookTestDom>;
  let root: Root;
  let restoreSpies: Array<() => void>;
  let restoreWarmingRefresh: () => void;
  let initialGlobalState: ReturnType<typeof useGlobalSessionsStore.getState>;
  let previousSurface: typeof window.__OPENCHAMBER_SURFACE__;

  const render = async (showOtherMachines = true) => {
    await act(async () => root.render(
      <SyncProvider sdk={createSdk()} directory="">
        <Probe showOtherMachines={showOtherMachines} />
      </SyncProvider>,
    ));
  };

  const seedDirectory = async (sessions: Session[]) => {
    await act(async () => directoryStore!.setState({ session: sessions }));
  };

  const seedGlobal = async (activeSessions: Session[], archivedSessions: Session[]) => {
    await act(async () => useGlobalSessionsStore.getState().applySnapshot(activeSessions, archivedSessions));
  };

  beforeEach(() => {
    dom = installHookTestDom();
    previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = 'desktop';
    initialGlobalState = useGlobalSessionsStore.getState();
    resetSessionOrdering();
    const spies = [
      spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home' }),
      spyOn(opencodeClient, 'getFilesystemHome').mockResolvedValue('/home'),
      spyOn(opencodeClient, 'getLocation').mockResolvedValue({
        directory: CURRENT_DIRECTORY,
        project: { id: 'project', directory: CURRENT_DIRECTORY, canonical: CURRENT_DIRECTORY },
      }),
      spyOn(opencodeClient, 'getConfig').mockResolvedValue({}),
      spyOn(opencodeClient, 'listProjects').mockResolvedValue([]),
    ];
    restoreSpies = spies.map((spy) => () => spy.mockRestore());
    const warmingRefresh = spyOn(useSessionWarmingStore.getState(), 'refresh').mockResolvedValue();
    restoreWarmingRefresh = () => warmingRefresh.mockRestore();
    root = createRoot(dom.container);
    directoryStore = null;
    collection = null;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useSessionMultiSelectStore.getState().clear();
    useGlobalSessionsStore.setState(initialGlobalState, true);
    resetSessionOrdering();
    restoreSpies.forEach((restore) => restore());
    restoreWarmingRefresh();
    window.__OPENCHAMBER_SURFACE__ = previousSurface;
    dom.restore();
  });

  test('When other machines are hidden then the sidebar should omit remote active, live and archived sessions until restored', async () => {
    const remote = '/nodes/a1b2c3d4e5f6/project';
    await render();
    await seedGlobal(
      [session(ACTIVE_ID, 10), session('remote', 20, false, remote), session('space', 30, false, '/spaces/a1b2c3d4e5f6/project')],
      [session(ARCHIVED_ID, 40, true), session('remoteArchive', 50, true, remote)],
    );
    await seedDirectory([session('remoteLive', 60, false, remote)]);
    const original = collectionIds('orderedSessions');
    expect(original).toContain('remoteLive');
    expect(original).toContain('remote');
    useSessionMultiSelectStore.getState().replaceAll([ACTIVE_ID, 'remote', 'remoteLive'], 'project');

    await render(false);

    expect([...useSessionMultiSelectStore.getState().selectedIds]).toEqual([ACTIVE_ID]);
    expect(collectionIds('orderedSessions').sort()).toEqual([ACTIVE_ID, 'space']);
    expect(collection?.archivedSessions.map((entry) => entry.id)).toEqual([ARCHIVED_ID]);
    await render(true);
    expect(collectionIds('orderedSessions')).toEqual(original);
    expect(collection?.archivedSessions.map((entry) => entry.id)).toContain('remoteArchive');
  });

  test('omits an archived global session when a directory store retains its active copy', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], [session(ARCHIVED_ID, 30, true)]);
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);

    for (const key of ['sessions', 'rootSessions', 'orderedSessions'] as const) {
      expect(collectionIds(key)).not.toContain(ARCHIVED_ID);
      expect(collectionIds(key)).toContain(ACTIVE_ID);
      expect(collectionIds(key)).toContain(UNKNOWN_ID);
      expect(collectionIds(key)).toHaveLength(2);
    }
  });

  test('uses raw archive membership when the archived display excludes a deleted worktree', async () => {
    await render();
    await seedGlobal(
      [session(ACTIVE_ID, 20)],
      [session(ARCHIVED_ID, 30, true, '/fixture/deleted-worktree')],
    );
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);

    expect(useGlobalSessionsStore.getState().archivedSessions.map((entry) => entry.id)).toContain(ARCHIVED_ID);
    expect(collection?.archivedSessions).toEqual([]);
    for (const key of ['sessions', 'rootSessions', 'orderedSessions'] as const) {
      expect(collectionIds(key)).not.toContain(ARCHIVED_ID);
      expect(collectionIds(key)).toContain(UNKNOWN_ID);
    }
  });

  test('includes an archived linked child whose gone folder only it names', async () => {
    const GONE_DIRECTORY = '/fixture/gone-child';
    const CHILD_ID = 'ses_archived_child';
    const realFetch = globalThis.fetch.bind(globalThis);
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes('/fs/directory-stats')) return realFetch(input, init);
      return Promise.resolve(Response.json({ results: [{ path: GONE_DIRECTORY, isDirectory: false, reason: 'not-found' }] }));
    });
    restoreSpies.push(() => fetchSpy.mockRestore());
    const folderMissing = new Promise<void>((resolve) => {
      const unsubscribe = useFolderPresenceStore.subscribe((state) => {
        if (!state.missing.has(GONE_DIRECTORY)) return;
        unsubscribe();
        resolve();
      });
    });
    await render();
    const child = { ...session(CHILD_ID, 30, true, GONE_DIRECTORY), parentID: ACTIVE_ID };
    await seedGlobal([session(ACTIVE_ID, 20)], [child]);
    await seedDirectory([session(ACTIVE_ID, 20)]);
    await act(async () => { await folderMissing; });
    expect(collection?.archivedSessions.map((entry) => entry.id)).toEqual([CHILD_ID]);
  });

  test('updates the live gap when archive membership arrives and restores one authoritative row', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], []);
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);
    expect(collectionIds('sessions')).toContain(ARCHIVED_ID);

    await seedGlobal([session(ACTIVE_ID, 20)], [session(ARCHIVED_ID, 30, true)]);
    expect(collectionIds('sessions')).not.toContain(ARCHIVED_ID);

    await seedGlobal([session(ACTIVE_ID, 20), session(ARCHIVED_ID, 50)], []);
    expect(collectionIds('sessions').filter((id) => id === ARCHIVED_ID)).toHaveLength(1);
  });

  test('a subsession of a parent the window does not hold stays nested while the child index lists that parent', async () => {
    const RUN_ID = 'ses_archived_run';
    const AGENT_ID = 'ses_agent';
    const agent = { ...session(AGENT_ID, 10), parentID: RUN_ID };
    const window = spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(false);
    restoreSpies.push(() => window.mockRestore());
    await render();
    await seedDirectory([]);

    // Before the list load says whether children are windowed, nothing can place the agent, so it is no root.
    await act(async () => useGlobalSessionsStore.getState().applySnapshot([session(ACTIVE_ID, 20), agent], [], 'loading'));
    expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);

    // A complete list without its parent: the missing-parent fallback shows it.
    await act(async () => { await learnChildSessionsWindow(); });
    await seedGlobal([session(ACTIVE_ID, 20), agent], []);
    expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID, AGENT_ID]);

    // The child index learns of its archived parent: nested again, and still in the collection.
    await act(async () => noteSessionChildEvent({ type: 'session.created', properties: { info: { ...session(RUN_ID, 30, true), parentID: ACTIVE_ID } } }));
    expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);
    expect(collectionIds('sessions')).toContain(AGENT_ID);

    await act(async () => noteSessionChildEvent({ type: 'session.deleted', properties: { sessionID: RUN_ID } }));
    expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID, AGENT_ID]);
  });

  test('keeps the collection stable for time-only updates to a globally covered directory record', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], []);
    await seedDirectory([session(ACTIVE_ID, 20), session(UNKNOWN_ID, 40)]);
    const sessions = collection?.sessions;
    const rootSessions = collection?.rootSessions;
    const orderedSessions = collection?.orderedSessions;

    await seedDirectory([session(ACTIVE_ID, 21), session(UNKNOWN_ID, 40)]);

    expect(collection?.sessions).toBe(sessions);
    expect(collection?.rootSessions).toBe(rootSessions);
    expect(collection?.orderedSessions).toBe(orderedSessions);
  });

  describe('when the server windows child sessions', () => {
    const RUN_ID = 'ses_archived_run';
    const AGENT_ID = 'ses_agent';
    const agent = { ...session(AGENT_ID, 10), parentID: RUN_ID };
    const RETRY_DELAYS = new Set([1_000, 2_000, 4_000, 8_000, 15_000, 30_000]);
    let indexReads = 0;
    let answerIndex: (response: Response) => void = () => undefined;

    const startWindowed = async (index: () => Promise<Response>) => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://sync.test', runtimeKey: `windowed-${Math.random()}` });
      const realFetch = globalThis.fetch.bind(globalThis);
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
        indexReads += 1;
        return index();
      });
      const windowSpy = spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true);
      restoreSpies.push(() => fetchSpy.mockRestore(), () => windowSpy.mockRestore());
      indexReads = 0;
      await render();
      await seedDirectory([]);
      await act(async () => useGlobalSessionsStore.getState().applySnapshot([session(ACTIVE_ID, 20), agent], [], 'loading'));
      expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);
      await act(async () => { await learnChildSessionsWindow(); });
      await seedGlobal([session(ACTIVE_ID, 20), agent], []);
    };

    test('a held child of a parent the window does not hold waits for the child index, then stays nested under it', async () => {
      await startWindowed(() => new Promise((resolve) => { answerIndex = resolve; }));
      expect(indexReads).toBe(1);
      expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);

      await act(async () => answerIndex(new Response(JSON.stringify({ children: {
        [RUN_ID]: { parentID: ACTIVE_ID, kind: 'operator-child', archived: true },
        [AGENT_ID]: { parentID: RUN_ID, kind: 'workflow-agent', archived: false },
      } }), { headers: { 'content-type': 'application/json' } })));
      expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);
      expect(collectionIds('sessions')).toContain(AGENT_ID);
    });

    test('a child index that never loads stops hiding the child once its retries run out', async () => {
      const realSetTimeout = globalThis.setTimeout;
      const timerSpy = spyOn(globalThis, 'setTimeout').mockImplementation(Object.assign((...parameters: Parameters<typeof setTimeout>) => {
        const [run, ms, ...rest] = parameters;
        return realSetTimeout(run, ms !== undefined && RETRY_DELAYS.has(ms) ? 0 : ms, ...rest);
      }, realSetTimeout));
      restoreSpies.push(() => timerSpy.mockRestore());
      await startWindowed(async () => new Response('unavailable', { status: 503 }));
      expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID]);

      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline && !collectionIds('rootSessions').includes(AGENT_ID)) {
        await act(async () => { await new Promise((done) => realSetTimeout(done, 10)); });
      }
      expect(indexReads).toBeGreaterThanOrEqual(RETRY_DELAYS.size + 1);
      expect(collectionIds('rootSessions')).toEqual([ACTIVE_ID, AGENT_ID]);
    });
  });
});
