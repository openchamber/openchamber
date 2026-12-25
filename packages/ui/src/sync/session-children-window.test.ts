import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { learnChildSessionsWindow, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { computeRollup } from '@/components/chat/work-status/useSubagentCostRollup';
import { flushPendingSessionWrites, persistGlobalSessionSnapshot, readGlobalSessionSnapshot } from './persist-cache';
import { getChatOnlyChildIds, subscribeChatOnlyChildren, withRecentTree } from './session-children-demand';
import { getIndexedParentId, getUnloadedChildIds, requestSidebarChildren, subscribeChildLinks } from './session-children-window';
import { withUnloadedChildren } from './session-cost-tree';
import { readDeferredGlobalUpdates, readSessionCostTree } from './session-event-router';
import { useSessionUIStore } from './session-ui-store';
import { readDirectoryWindowChildren } from './session-lineage-loader';

const PARENT_ID = 'ses_parent';
const CHILD_ID = 'ses_child';
const RETRY_DELAYS = new Set([1_000, 2_000, 4_000, 8_000, 15_000, 30_000]);

const session = (id: string, cost: number, parentID?: string): Session => {
  const record: Session = {
    id, directory: '/project', projectID: 'project', title: id, time: { created: 1, updated: 1 },
    cost, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
  if (parentID) {
    record.parentID = parentID;
    record.metadata = { openchamber: { kind: 'operator-child', parentID } };
  }
  return record;
};

const memoryStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
};

const shownTotal = (): number | null => {
  const tree = readSessionCostTree(useGlobalSessionsStore.getState(), readDeferredGlobalUpdates(), []);
  return computeRollup(withUnloadedChildren(tree, getUnloadedChildIds), PARENT_ID).totalCost;
};

const watchers = new Set<() => void>();
const noteChange = () => { for (const check of [...watchers]) check(); };
const until = (done: () => boolean) => new Promise<void>((resolve) => {
  const check = () => {
    if (!done()) return;
    watchers.delete(check);
    resolve();
  };
  watchers.add(check);
  check();
});

describe('the session cost of a parent whose children are windowed', () => {
  let restores: Array<() => void>;
  let initialGlobalState: ReturnType<typeof useGlobalSessionsStore.getState>;
  let childReads: number;
  let readChild: () => Promise<Session>;
  let links: [string, string][];
  let listChildren: () => Session[];

  beforeEach(async () => {
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
    initialGlobalState = useGlobalSessionsStore.getState();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://sync.test', runtimeKey: `cost-window-${Math.random()}` });
    childReads = 0;
    links = [[CHILD_ID, PARENT_ID]];
    listChildren = () => [];
    readChild = async () => session(CHILD_ID, 40, PARENT_ID);
    const realFetch = globalThis.fetch.bind(globalThis);
    const realSetTimeout = globalThis.setTimeout;
    const spies = [
      spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
        const children = Object.fromEntries(links.map(([id, parentID]) => [id, { parentID, kind: 'operator-child', archived: false }]));
        return new Response(JSON.stringify({ children }), { headers: { 'content-type': 'application/json' } });
      }),
      spyOn(globalThis, 'setTimeout').mockImplementation(Object.assign((...parameters: Parameters<typeof setTimeout>) => {
        const [run, ms, ...rest] = parameters;
        return realSetTimeout(run, ms !== undefined && RETRY_DELAYS.has(ms) ? 0 : ms, ...rest);
      }, realSetTimeout)),
      spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true),
      spyOn(opencodeClient, 'listSessionsPage').mockImplementation(async () => ({ sessions: listChildren(), cursor: {} })),
      spyOn(opencodeClient, 'getSessionUnscoped').mockImplementation(async (id) => {
        if (id !== CHILD_ID) throw new Error(`unexpected read of ${id}`);
        childReads += 1;
        noteChange();
        return readChild();
      }),
    ];
    restores = [
      useGlobalSessionsStore.subscribe(noteChange),
      ...spies.map((spy) => () => spy.mockRestore()),
      () => {
        if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
        else Reflect.deleteProperty(globalThis, 'localStorage');
      },
    ];
    await learnChildSessionsWindow();
  });

  afterEach(() => {
    watchers.clear();
    requestSidebarChildren({ expanded: [], collapsed: [], listed: () => true, filterKey: 'all' });
    useSessionUIStore.setState({ currentSessionId: null });
    useGlobalSessionsStore.setState(initialGlobalState, true);
    restores.forEach((restore) => restore());
  });

  const open = (sessionId: string, held: Session[]) => {
    useGlobalSessionsStore.getState().applySnapshot(held, [], 'ready');
    getIndexedParentId(CHILD_ID);
    useSessionUIStore.setState({ currentSessionId: sessionId });
  };
  const openParent = (held: Session[]) => open(PARENT_ID, held);

  test('opening a wide tree publishes its children together and leaves unrelated trees out', async () => {
    links = [];
    for (let index = 0; index < 60; index++) {
      links.push([`branch_${index}`, PARENT_ID], [`leaf_branch_${index}`, `branch_${index}`]);
    }
    const records = links.map(([id, parent]) => session(id, 1, parent));
    let pages = 0;
    listChildren = () => {
      pages++;
      return [...records, session('unrelated', 1, 'other')];
    };
    const publications: number[] = [];
    restores.push(useGlobalSessionsStore.subscribe((state, previous) => {
      if (previous.activeSessions !== state.activeSessions && state.entityById.has('branch_0')) publications.push(state.activeSessions.length);
    }));
    openParent([session(PARENT_ID, 2)]);
    await until(() => useGlobalSessionsStore.getState().entityById.has('leaf_branch_59'));
    expect(publications).toEqual([121]);
    expect(pages).toBe(1);
    expect(shownTotal()).toBe(122);
    expect(useGlobalSessionsStore.getState().entityById.has('unrelated')).toBe(false);
  });

  test('the open session keeps its children for the chat, and the sidebar gets what it shows for a closed row', async () => {
    const ids = Array.from({ length: 60 }, (_, index) => `child_${index}`);
    links = ids.map((id) => [id, PARENT_ID]);
    listChildren = () => ids.map((id) => session(id, 1, PARENT_ID));
    const row = { listed: () => true, filterKey: 'all' };
    const shownInSidebar = () => useGlobalSessionsStore.getState().activeSessions.map((entry) => entry.id).filter((id) => ids.includes(id) && !getChatOnlyChildIds().has(id));
    const shownAtArrival: string[][] = [];
    restores.push(subscribeChatOnlyChildren(noteChange), useGlobalSessionsStore.subscribe((state, previous) => {
      if (state.entityById.has('child_59') && !previous.entityById.has('child_59')) shownAtArrival.push(shownInSidebar());
    }));
    useGlobalSessionsStore.getState().applySnapshot([session(PARENT_ID, 2), session('other', 1)], [], 'ready');
    requestSidebarChildren({ ...row, expanded: [], collapsed: [{ id: PARENT_ID, archived: false }] });
    useSessionUIStore.setState({ currentSessionId: PARENT_ID });
    await until(() => useGlobalSessionsStore.getState().entityById.has('child_59'));
    expect(shownAtArrival).toEqual([['child_0']]);

    requestSidebarChildren({ ...row, expanded: [PARENT_ID], collapsed: [] });
    await until(() => getChatOnlyChildIds().size === 0);
    expect(shownInSidebar().sort()).toEqual([...ids].sort());

    requestSidebarChildren({ ...row, expanded: [], collapsed: [{ id: PARENT_ID, archived: false }] });
    await until(() => getChatOnlyChildIds().size === 59);
    useSessionUIStore.setState({ currentSessionId: 'child_7' });
    expect(shownInSidebar().sort()).toEqual(['child_0', 'child_7']);
  });

  test('leaving a session does not rebuild the session list in the same task, and its children go once four others were opened', async () => {
    const ids = Array.from({ length: 60 }, (_, index) => `child_${index}`);
    links = ids.map((id) => [id, PARENT_ID]);
    listChildren = () => ids.map((id) => session(id, 1, PARENT_ID));
    openParent([session(PARENT_ID, 2), session('other', 1)]);
    await until(() => useGlobalSessionsStore.getState().entityById.has('child_59'));
    const before = useGlobalSessionsStore.getState().activeSessions;

    useSessionUIStore.setState({ currentSessionId: 'other' });
    expect(useGlobalSessionsStore.getState().activeSessions).toBe(before);
    for (const id of ['second', 'third', 'fourth']) useSessionUIStore.setState({ currentSessionId: id });
    await until(() => !useGlobalSessionsStore.getState().entityById.has('child_59'));
    expect(getChatOnlyChildIds().size).toBe(0);
  });

  test('the last four opened sessions keep their children, and reopening one moves it to the front', () => {
    const recent = ['lead', 'second', 'third', 'fourth'].reduce<string[]>(withRecentTree, []);
    expect(recent).toEqual(['fourth', 'third', 'second', 'lead']);
    expect(withRecentTree(recent, 'lead')).toEqual(['lead', 'fourth', 'third', 'second']);
    expect(withRecentTree(recent, 'fifth')).not.toContain('lead');
  });

  test('leaving a session before its child arrives never puts the child in the sidebar store', async () => {
    let answer: (record: Session) => void = () => undefined;
    readChild = () => new Promise((resolve) => { answer = resolve; });
    const arrivals: string[] = [];
    restores.push(useGlobalSessionsStore.subscribe((state) => {
      if (state.entityById.has(CHILD_ID)) arrivals.push(CHILD_ID);
    }));
    openParent([session(PARENT_ID, 2), session('other', 1)]);
    await until(() => childReads === 1);
    const previousDirectory = useSessionUIStore.getState().currentSessionDirectory;
    useSessionUIStore.setState({ currentSessionDirectory: '/project' });
    const demand = readDirectoryWindowChildren('/project', []);
    useSessionUIStore.setState({ currentSessionId: 'other', currentSessionDirectory: previousDirectory });
    answer(session(CHILD_ID, 40, PARENT_ID));
    await demand;
    expect(arrivals).toEqual([]);
  });

  const restoredChild = (): Session => {
    persistGlobalSessionSnapshot([session(PARENT_ID, 2), session(CHILD_ID, 40, PARENT_ID)]);
    flushPendingSessionWrites();
    const restored = readGlobalSessionSnapshot().find((entry) => entry.id === CHILD_ID);
    if (!restored) throw new Error('the saved list lost the child');
    return restored;
  };

  test('a child restored from the saved list without its cost is read again, and the total waits for it', async () => {
    let answer: (record: Session) => void = () => undefined;
    readChild = () => new Promise((resolve) => { answer = resolve; });

    openParent([session(PARENT_ID, 2), restoredChild()]);
    await until(() => childReads === 1);

    expect(childReads).toBe(1);
    expect(shownTotal()).toBeNull();

    answer(session(CHILD_ID, 40, PARENT_ID));
    await until(() => shownTotal() !== null);
    expect(shownTotal()).toBe(42);
  });

  test('an open child restored from the saved list without its cost is read again', async () => {
    open(CHILD_ID, [session(PARENT_ID, 2), restoredChild()]);
    await until(() => useGlobalSessionsStore.getState().entityById.get(CHILD_ID)?.cost === 40);

    expect(childReads).toBe(1);
  });

  test('a child whose read failed leaves the total unknown until the retry loads it', async () => {
    let fail: (error: Error) => void = () => undefined;
    readChild = () => new Promise((_resolve, reject) => { fail = reject; });

    openParent([session(PARENT_ID, 2)]);
    await until(() => childReads === 1);

    expect(shownTotal()).toBeNull();

    readChild = async () => session(CHILD_ID, 40, PARENT_ID);
    fail(new Error('read failed (500)'));
    await until(() => shownTotal() !== null);
    expect(childReads).toBe(2);
    expect(shownTotal()).toBe(42);
  });
});

describe('a collapsed parent in the sidebar', () => {
  const STALE_ID = 'ses_stale_child';
  const OTHER_ID = 'ses_other_child';
  const NEXT_PARENT_ID = 'ses_next_parent';
  const NEXT_CHILD_ID = 'ses_next_child';
  let restores: Array<() => void>;
  let initialGlobalState: ReturnType<typeof useGlobalSessionsStore.getState>;
  let reads: Map<string, number>;
  let readStale: () => Promise<Session>;

  const held = (id: string) => useGlobalSessionsStore.getState().entityById.get(id);
  // Collapsed rows are handled in order, so the next row's read marks the first row as handled.
  let request = {
    expanded: [],
    collapsed: [{ id: PARENT_ID, archived: false }, { id: NEXT_PARENT_ID, archived: false }],
    listed: () => true,
    filterKey: 'all',
  };

  beforeEach(async () => {
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
    initialGlobalState = useGlobalSessionsStore.getState();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://sync.test', runtimeKey: `collapsed-window-${Math.random()}` });
    reads = new Map();
    readStale = () => new Promise(() => undefined);
    const realFetch = globalThis.fetch.bind(globalThis);
    const index = {
      [STALE_ID]: { parentID: PARENT_ID, kind: 'operator-child', archived: true },
      [OTHER_ID]: { parentID: PARENT_ID, kind: 'operator-child', archived: false },
      [NEXT_CHILD_ID]: { parentID: NEXT_PARENT_ID, kind: 'operator-child', archived: false },
    };
    const spies = [
      spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
        return new Response(JSON.stringify({ children: index }), { headers: { 'content-type': 'application/json' } });
      }),
      spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true),
      spyOn(opencodeClient, 'listSessionsPage').mockResolvedValue({ sessions: [], cursor: {} }),
      spyOn(opencodeClient, 'getSessionUnscoped').mockImplementation(async (id) => {
        reads.set(id, (reads.get(id) ?? 0) + 1);
        noteChange();
        if (id === STALE_ID) return readStale();
        if (id === NEXT_CHILD_ID) return session(id, 3, NEXT_PARENT_ID);
        // A second read of the same child is the load-and-drop loop; it never answers, so the loop stops here.
        if (id === OTHER_ID) return reads.get(id) === 1 ? session(id, 3, PARENT_ID) : new Promise<Session>(() => undefined);
        throw new Error(`unexpected read of ${id}`);
      }),
    ];
    restores = [
      // The sidebar publishes its demand on every build, and a store change rebuilds it.
      useGlobalSessionsStore.subscribe(() => {
        requestSidebarChildren(request);
        noteChange();
      }),
      subscribeChildLinks(noteChange),
      ...spies.map((spy) => () => spy.mockRestore()),
      () => {
        if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
        else Reflect.deleteProperty(globalThis, 'localStorage');
      },
    ];
    await learnChildSessionsWindow();
  });

  afterEach(() => {
    watchers.clear();
    useGlobalSessionsStore.setState(initialGlobalState, true);
    restores.forEach((restore) => restore());
  });

  const showCollapsedRows = async (alsoHeld: Session[] = []) => {
    // The held record still says active while the server's index already says archived.
    useGlobalSessionsStore.getState().applySnapshot([session(PARENT_ID, 2), session(NEXT_PARENT_ID, 1), session(STALE_ID, 1, PARENT_ID), ...alsoHeld], [], 'ready');
    await until(() => getIndexedParentId(STALE_ID) === PARENT_ID);
    requestSidebarChildren(request);
  };

  test('a held child shown under the row keeps the row from loading another one', async () => {
    await showCollapsedRows();
    await until(() => reads.has(NEXT_CHILD_ID) || reads.has(OTHER_ID));

    expect(reads.get(OTHER_ID)).toBeUndefined();
    expect(held(STALE_ID)).toBeDefined();
  });

  test('a held child whose archived state disagrees with the index is read again, and the row then loads one child once', async () => {
    readStale = async () => ({ ...session(STALE_ID, 1, PARENT_ID), time: { created: 1, updated: 2, archived: 2 } });
    await showCollapsedRows();
    await until(() => held(STALE_ID)?.time?.archived === 2 && held(OTHER_ID) !== undefined);

    expect(reads.get(OTHER_ID)).toBe(1);
  });

  test('a loaded child stays while its row is listed and goes once the row is gone', async () => {
    useGlobalSessionsStore.getState().applySnapshot([session(PARENT_ID, 2), session(NEXT_PARENT_ID, 1)], [], 'ready');
    await until(() => getIndexedParentId(NEXT_CHILD_ID) === NEXT_PARENT_ID);
    requestSidebarChildren(request);
    await until(() => held(NEXT_CHILD_ID) !== undefined && held(OTHER_ID) !== undefined);

    const listed = request;
    request = { ...listed, collapsed: listed.collapsed.filter(({ id }) => id !== NEXT_PARENT_ID) };
    requestSidebarChildren(request);
    await until(() => held(NEXT_CHILD_ID) === undefined);
    expect(held(OTHER_ID)).toBeDefined();
    request = listed;
  });

  test('a rename that lands while the held child is read again is kept', async () => {
    let answer: (record: Session) => void = () => undefined;
    readStale = () => new Promise((resolve) => { answer = resolve; });
    // A second disagreeing child is replaced by the same write, which marks when the answers were applied.
    await showCollapsedRows([{ ...session(NEXT_CHILD_ID, 3, NEXT_PARENT_ID), time: { created: 1, updated: 1, archived: 1 } }]);
    await until(() => reads.has(STALE_ID));

    const stale = held(STALE_ID);
    if (!stale) throw new Error('the held child is gone');
    useGlobalSessionsStore.getState().upsertSessions([{ ...stale, title: 'renamed', time: { created: 1, updated: 3 } }]);
    answer({ ...session(STALE_ID, 1, PARENT_ID), time: { created: 1, updated: 2, archived: 2 } });
    await until(() => held(NEXT_CHILD_ID)?.time?.archived === undefined);

    expect(held(STALE_ID)?.title).toBe('renamed');
  });
});

describe('a directory bootstrap that reads its active children back', () => {
  let restores: Array<() => void>;
  let initialGlobalState: ReturnType<typeof useGlobalSessionsStore.getState>;
  // The parent sits on a sidebar page that is not shown, so no row asks for its children.
  const request = { expanded: [], collapsed: [], listed: () => true, filterKey: 'all' };

  beforeEach(async () => {
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
    initialGlobalState = useGlobalSessionsStore.getState();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://sync.test', runtimeKey: `bootstrap-window-${Math.random()}` });
    const realFetch = globalThis.fetch.bind(globalThis);
    const spies = [
      spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
        return new Response(JSON.stringify({ children: { [CHILD_ID]: { parentID: PARENT_ID, kind: 'operator-child', archived: false } } }), { headers: { 'content-type': 'application/json' } });
      }),
      spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true),
      spyOn(opencodeClient, 'listSessionsPage').mockResolvedValue({ sessions: [], cursor: {} }),
      spyOn(opencodeClient, 'getSessionUnscoped').mockImplementation(async (id) => {
        if (id !== CHILD_ID) throw new Error(`unexpected read of ${id}`);
        return session(CHILD_ID, 40, PARENT_ID);
      }),
    ];
    restores = [
      // The sidebar publishes its demand on every build, and a store change rebuilds it.
      useGlobalSessionsStore.subscribe(() => { requestSidebarChildren(request); noteChange(); }),
      subscribeChildLinks(noteChange),
      ...spies.map((spy) => () => spy.mockRestore()),
      () => {
        if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
        else Reflect.deleteProperty(globalThis, 'localStorage');
      },
    ];
    await learnChildSessionsWindow();
  });

  afterEach(() => {
    watchers.clear();
    useGlobalSessionsStore.setState(initialGlobalState, true);
    restores.forEach((restore) => restore());
  });

  test('an active child whose parent no sidebar row shows is returned', async () => {
    useGlobalSessionsStore.getState().applySnapshot([session(PARENT_ID, 2)], [], 'ready');
    await until(() => getIndexedParentId(CHILD_ID) === PARENT_ID);

    const children = await readDirectoryWindowChildren('/project', [CHILD_ID]);

    expect(children?.map((child) => child.id)).toEqual([CHILD_ID, PARENT_ID]);
  });
});
