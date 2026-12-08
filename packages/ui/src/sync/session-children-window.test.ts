import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { learnChildSessionsWindow, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { computeRollup } from '@/components/chat/work-status/useSubagentCostRollup';
import { flushPendingSessionWrites, persistGlobalSessionSnapshot, readGlobalSessionSnapshot } from './persist-cache';
import { getIndexedParentId, getUnloadedChildIds } from './session-children-window';
import { withUnloadedChildren } from './session-cost-tree';
import { readDeferredGlobalUpdates, readSessionCostTree } from './session-event-router';
import { useSessionUIStore } from './session-ui-store';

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

  beforeEach(async () => {
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
    initialGlobalState = useGlobalSessionsStore.getState();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://sync.test', runtimeKey: `cost-window-${Math.random()}` });
    childReads = 0;
    readChild = async () => session(CHILD_ID, 40, PARENT_ID);
    const realFetch = globalThis.fetch.bind(globalThis);
    const realSetTimeout = globalThis.setTimeout;
    const spies = [
      spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (!String(input instanceof Request ? input.url : input).includes('/session-index/children')) return realFetch(input, init);
        return new Response(JSON.stringify({ children: { [CHILD_ID]: { parentID: PARENT_ID, kind: 'operator-child', archived: false } } }), { headers: { 'content-type': 'application/json' } });
      }),
      spyOn(globalThis, 'setTimeout').mockImplementation(Object.assign((...parameters: Parameters<typeof setTimeout>) => {
        const [run, ms, ...rest] = parameters;
        return realSetTimeout(run, ms !== undefined && RETRY_DELAYS.has(ms) ? 0 : ms, ...rest);
      }, realSetTimeout)),
      spyOn(opencodeClient, 'supportsSessionWindow').mockResolvedValue(true),
      spyOn(opencodeClient, 'listSessionsPage').mockResolvedValue({ sessions: [], cursor: {} }),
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
