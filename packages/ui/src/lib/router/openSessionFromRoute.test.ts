import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { OpencodeApiError, opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { isSessionPinned } from '@/lib/sessionPins';

import { useBtwStore } from '@/stores/useBtwStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { clearLastActiveSession, persistLastActiveSession } from '@/sync/last-session-cache';
import { beginLastSessionRestore } from '@/sync/last-session-restore';
import { getRememberedSessionDirectory, useSessionUIStore } from '@/sync/session-ui-store';
import { openSessionFromToast } from '@/sync/session-navigation';

import { openSession, openSessionForNotice, openSessionLink } from './openSessionFromRoute';

const SESSION_ID = 'ses_linear_open';
const PROJECT_DIR = '/projects/linear-from-url';
const OTHER_DIR = '/projects/linear-from-url-other';
const WORKTREE_DIR = '/projects/linear-from-url-worktrees/feature';

const BTW_PARENT_ID = 'ses_btw_parent';
const BTW_FORK_ID = 'ses_btw_fork';

const buildSession = (id: string, directory: string): Session => ({
  id,
  projectID: 'project',
  directory,
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
});

const buildBtwFork = (parentId: string, directory: string): Session => ({
  ...buildSession(BTW_FORK_ID, directory),
  parentID: parentId,
  metadata: { openchamber: { kind: 'btw', originalSessionID: parentId } },
});

const useSessions = (sessions: Session[]): void => {
  useGlobalSessionsStore.setState({
    activeSessions: sessions,
    archivedSessions: [],
    entityById: new Map(sessions.map((session) => [session.id, session])),
    hasLoaded: true,
    status: 'ready',
  });
};

describe('openSessionFromRoute', () => {
  test('native jump-list entries ignore unknown sessions and open known sessions', async () => {
    useSessions([buildSession(SESSION_ID, PROJECT_DIR)]);
    useSessionUIStore.getState().setCurrentSession(SESSION_ID, PROJECT_DIR);
    await openSession('ses_unknown', { requireKnownSession: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe(SESSION_ID);
    useSessionUIStore.getState().setCurrentSession(null);
    await openSession(SESSION_ID, { requireKnownSession: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe(SESSION_ID);
  });

  test('a jump-list lookup does not override a session selected while it waits', async () => {
    const otherId = 'ses_selected_after_jump';
    useSessions([buildSession(SESSION_ID, PROJECT_DIR), buildSession(otherId, OTHER_DIR)]);
    useSessionUIStore.getState().setCurrentSession(null);
    const opening = openSession(SESSION_ID, { requireKnownSession: true });
    useSessionUIStore.getState().setCurrentSession(otherId, OTHER_DIR);
    await opening;
    expect(useSessionUIStore.getState().currentSessionId).toBe(otherId);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(OTHER_DIR);
  });
  beforeEach(() => {
    useProjectsStore.setState({ projects: [PROJECT_DIR, OTHER_DIR, WORKTREE_DIR].map((path) => ({ id: path, path })) });
    useSessionUIStore.getState().setCurrentSession(null);
    useGlobalSessionsStore.setState({
      activeSessions: [],
      archivedSessions: [],
      entityById: new Map(),
      sessionsByDirectory: new Map(),
      hasLoaded: true,
      status: 'ready',
    });
    useBtwStore.setState({ byParent: {} });
  });

  test('selects the routed session once the global list knows its directory', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [buildSession(SESSION_ID, PROJECT_DIR)],
      archivedSessions: [],
      hasLoaded: true,
      status: 'ready',
    });

    await openSession(SESSION_ID);

    expect(useSessionUIStore.getState().currentSessionId).toBe(SESSION_ID);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
  });

  const machine = '/nodes/abcdef123456';
  const space = '/spaces/123456abcdef';
  for (const { from, to, id, scope } of [
    { from: PROJECT_DIR, to: `${machine}/checkout`, id: 'ses_machinenotice' },
    { from: `${machine}/checkout`, to: PROJECT_DIR, id: 'ses_localnotice' },
    { from: `${machine}/checkout`, to: `${machine}/older`, id: 'ses_oldernotice', scope: machine },
    { from: `${space}/checkout`, to: `${space}/other`, id: 'ses_spacenotice', scope: space },
  ]) {
    test(`a notification opens an unlisted session in ${to} while viewing ${from}`, async () => {
      useSessions([buildSession(SESSION_ID, from)]);
      await useSessionUIStore.getState().setCurrentSession(SESSION_ID, from);
      const resolver = getRuntimeUrlResolver();
      const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const request = new Request(input, init);
        if (new URL(request.url).pathname !== `/api/session/${id}`) return new Response(null, { status: 404 });
        if (request.headers.get('x-opencode-directory') !== (scope ? encodeURIComponent(scope) : null)) {
          return Response.json({ _tag: 'SessionNotFoundError', sessionID: id, message: 'no such session' }, { status: 404 });
        }
        const metadata = { openchamber: { pinned: { at: 1 } } };
        return Response.json({ data: { ...buildSession(id, to), location: { directory: to }, metadata } });
      });
      try {
        configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.test' });
        opencodeClient.reconnectToRuntimeBaseUrl();
        await openSessionForNotice(id, { messageId: 'msg_reply' });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(useSessionUIStore.getState().currentSessionId).toBe(id);
        expect(useSessionUIStore.getState().currentSessionDirectory).toBe(to);
        expect(isSessionPinned(useSessionPinnedStore.getState().ids, to, id)).toBe(true);
      } finally {
        setRuntimeUrlResolver(resolver);
        opencodeClient.reconnectToRuntimeBaseUrl();
        fetch.mockRestore();
      }
    });
  }

  for (const directory of [PROJECT_DIR, `${space}/../..${PROJECT_DIR}`, `${space}/%2e%2e/%2e%2e${PROJECT_DIR}`]) {
    test(`a space cannot redirect an unlisted notification to ${directory}`, async () => {
      const from = `${space}/checkout`;
      const id = 'ses_foreignnotice';
      useSessions([buildSession(SESSION_ID, from)]);
      await useSessionUIStore.getState().setCurrentSession(SESSION_ID, from);
      const hub = spyOn(opencodeClient, 'getSessionUnscoped').mockRejectedValue(
        new OpencodeApiError('session.get', 'missing', { status: 404, tag: 'SessionNotFoundError' }),
      );
      const inside = spyOn(opencodeClient, 'getSession').mockResolvedValue(buildSession(id, directory));
      try {
        await openSessionForNotice(id);
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(inside).toHaveBeenCalledTimes(1);
        expect(useSessionUIStore.getState().currentSessionId).toBe(SESSION_ID);
        expect(useSessionUIStore.getState().currentSessionDirectory).toBe(from);
      } finally {
        inside.mockRestore();
        hub.mockRestore();
      }
    });
  }

  describe('at launch, before the list knows the linked session', () => {
    const LAST_ID = 'ses_lastopen';
    const LINKED_ID = 'ses_linkedcold';
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
    const connection = useConfigStore.getState();
    let resolver: ReturnType<typeof getRuntimeUrlResolver>;
    let reads: Array<(response: Response) => void>;
    let restoreFetch: () => void;

    const answer = async (read: number, response: Response) => {
      for (let turn = 0; turn < 50 && !reads[read]; turn += 1) await settle();
      const respond = reads[read];
      if (!respond) throw new Error(`The session was not read ${read + 1} times`);
      respond(response);
    };
    const found = () => Response.json({ data: { ...buildSession(LINKED_ID, PROJECT_DIR), location: { directory: PROJECT_DIR } } });
    const missing = () => Response.json({ _tag: 'SessionNotFoundError', sessionID: LINKED_ID, message: 'no such session' }, { status: 404 });

    beforeEach(() => {
      reads = [];
      resolver = getRuntimeUrlResolver();
      const fetch = spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const request = new Request(input, init);
        if (new URL(request.url).pathname !== `/api/session/${LINKED_ID}`) return Promise.resolve(new Response(null, { status: 404 }));
        return new Promise((resolve) => { reads.push(resolve); });
      });
      restoreFetch = () => fetch.mockRestore();
      configureRuntimeUrlResolver({ apiBaseUrl: 'https://launch.test' });
      opencodeClient.reconnectToRuntimeBaseUrl();
      useSessions([buildSession(LAST_ID, OTHER_DIR)]);
      persistLastActiveSession(getRuntimeKey(), { sessionId: LAST_ID, directory: OTHER_DIR });
    });

    afterEach(() => {
      clearLastActiveSession(getRuntimeKey());
      useConfigStore.setState({ isConnected: connection.isConnected, hasEverConnected: connection.hasEverConnected });
      restoreFetch();
      setRuntimeUrlResolver(resolver);
      opencodeClient.reconnectToRuntimeBaseUrl();
    });

    test('a link refused while OpenCode starts opens once OpenCode connects', async () => {
      useConfigStore.setState({ isConnected: false, hasEverConnected: false });
      await openSessionLink(LINKED_ID, null);
      await answer(0, Response.json({ error: 'OpenCode is restarting', restarting: true }, { status: 503 }));
      await settle();
      expect(reads).toHaveLength(1);

      useConfigStore.setState({ isConnected: true, hasEverConnected: true });
      await settle();
      await answer(1, found());
      await settle();
      expect(useSessionUIStore.getState().currentSessionId).toBe(LINKED_ID);
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
    });

    test('a session selected while OpenCode starts wins over the link that waits', async () => {
      useConfigStore.setState({ isConnected: false, hasEverConnected: false });
      await openSessionLink(LINKED_ID, null);
      await answer(0, new Response(null, { status: 503 }));
      await settle();
      useSessionUIStore.getState().setCurrentSession(LAST_ID, OTHER_DIR);
      useConfigStore.setState({ isConnected: true, hasEverConnected: true });
      await settle();
      await answer(1, found());
      await settle();
      expect(useSessionUIStore.getState().currentSessionId).toBe(LAST_ID);
    });

    test('the last session does not replace a link that is still being looked up', async () => {
      const restore = beginLastSessionRestore({ selectNow: false, refresh: false });
      await openSessionLink(LINKED_ID, null);
      const restored = restore();
      await settle();
      await answer(0, found());
      expect(await restored).toBe('none');
      expect(useSessionUIStore.getState().currentSessionId).toBe(LINKED_ID);
    });

    test('a link to a deleted session is asked for once and leaves the last session to reopen', async () => {
      useConfigStore.setState({ isConnected: false, hasEverConnected: false });
      const restore = beginLastSessionRestore({ selectNow: false, refresh: false });
      await openSessionLink(LINKED_ID, null);
      const restored = restore();
      await answer(0, missing());
      expect(await restored).toBe('restored');
      expect(reads).toHaveLength(1);
      expect(useSessionUIStore.getState().currentSessionId).toBe(LAST_ID);
    });
  });

  test('an old session link follows a move there and back', async () => {
    const original = 'ses_00000000original';
    const away = 'ses_00000000away';
    const returned = 'ses_00000000returned';
    useSessions([buildSession(returned, PROJECT_DIR)]);
    const realFetch = globalThis.fetch;
    const fetch = spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const id = /\/session-moves\/([^?]+)$/.exec(url)?.[1];
      if (!id) return realFetch(input, init);
      const redirect = id === original ? { sessionId: away, machine: 'Island', key: '/nodes/abcdef123456/checkout' }
        : id === away ? { sessionId: returned, machine: 'Laptop', key: PROJECT_DIR } : null;
      return Promise.resolve(Response.json({ redirect }));
    });
    try {
      await openSessionLink(original, null);
      for (let tick = 0; tick < 200 && useSessionUIStore.getState().currentSessionId !== returned; tick += 1) {
        await Promise.resolve();
      }
      expect(useSessionUIStore.getState().currentSessionId).toBe(returned);
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
    } finally {
      fetch.mockRestore();
    }
  });
  // Scheduled tasks' "Open session" opens a run's session by id while the
  // project root is active; a session in a linked worktree must open there.
  test('opens a worktree session in its worktree while the project root is active', async () => {
    const rootId = 'ses_linear_root';
    const worktreeId = 'ses_linear_worktree';
    useGlobalSessionsStore.setState({
      activeSessions: [buildSession(rootId, PROJECT_DIR), buildSession(worktreeId, WORKTREE_DIR)],
      archivedSessions: [],
      hasLoaded: true,
      status: 'ready',
    });
    useSessionUIStore.getState().setCurrentSession(rootId, PROJECT_DIR);

    await openSession(worktreeId);

    expect(useSessionUIStore.getState().currentSessionId).toBe(worktreeId);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(WORKTREE_DIR);
    expect(getRememberedSessionDirectory(worktreeId).runtime).toBe(WORKTREE_DIR);
  });

  // A /btw fork is a side transcript inside its parent's panel: opening it by
  // id (a completion notification, a push, a toast) must land on the parent.
  test('opens a /btw fork as its parent and expands the parent panel', async () => {
    useSessions([
      buildSession(BTW_PARENT_ID, PROJECT_DIR),
      buildBtwFork(BTW_PARENT_ID, PROJECT_DIR),
    ]);
    useBtwStore.getState().setPanelState(BTW_PARENT_ID, { collapsed: true });
    useSessionUIStore.getState().setCurrentSession(SESSION_ID, OTHER_DIR);

    await openSession(BTW_FORK_ID);

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_PARENT_ID);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
    expect(useBtwStore.getState().byParent[BTW_PARENT_ID]?.collapsed).toBe(false);
  });

  // A cold launch from a notification may not have the fork record yet: the
  // first selection guesses, and the global list then resolves the parent.
  test('resolves a fork once the global list arrives', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        buildSession(BTW_PARENT_ID, PROJECT_DIR),
        buildBtwFork(BTW_PARENT_ID, PROJECT_DIR),
      ],
      archivedSessions: [],
      entityById: new Map(),
      hasLoaded: false,
      status: 'ready',
    });

    await openSession(BTW_FORK_ID);

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_PARENT_ID);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
    expect(useBtwStore.getState().byParent[BTW_PARENT_ID]?.collapsed).toBe(false);
  });

  test('opens a fork as itself when its parent is gone', async () => {
    useSessions([buildBtwFork(BTW_PARENT_ID, PROJECT_DIR)]);

    await openSession(BTW_FORK_ID);

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_FORK_ID);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
  });

  // The toast's "Open session" reaches this module through the opener it
  // registers, so moving that registration out of the session store must keep
  // the toast path working.
  test('opens a toast target through the opener this module registers', async () => {
    useSessions([
      buildSession(BTW_PARENT_ID, PROJECT_DIR),
      buildBtwFork(BTW_PARENT_ID, PROJECT_DIR),
    ]);

    openSessionFromToast(BTW_FORK_ID, PROJECT_DIR);

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_PARENT_ID);
    expect(useBtwStore.getState().byParent[BTW_PARENT_ID]?.collapsed).toBe(false);
  });

  // A message link names one message inside the transcript that holds it. For
  // a `/btw` answer that transcript is the fork, so the fork opens alone.
  test('keeps a /btw fork when a message link names it', async () => {
    useSessions([
      buildSession(BTW_PARENT_ID, PROJECT_DIR),
      buildBtwFork(BTW_PARENT_ID, PROJECT_DIR),
    ]);

    await openSessionLink(BTW_FORK_ID, 'msg_btw_answer');

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_FORK_ID);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
    expect(useBtwStore.getState().byParent[BTW_PARENT_ID]).toBeUndefined();
  });

  // A desktop notification carries the directory of the session it names, so
  // the parent is selected immediately instead of after the global list loads.
  test('opens a notification target as the parent without waiting for the list', async () => {
    useSessions([
      buildSession(BTW_PARENT_ID, PROJECT_DIR),
      buildBtwFork(BTW_PARENT_ID, PROJECT_DIR),
    ]);

    const opening = openSession(BTW_FORK_ID, { directory: PROJECT_DIR });

    expect(useSessionUIStore.getState().currentSessionId).toBe(BTW_PARENT_ID);
    await opening;
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(PROJECT_DIR);
  });
});
