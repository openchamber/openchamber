import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Session } from '@/lib/opencode/model';
import { CHAT_DRAFT_PROJECT_ID, ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { opencodeClient } from '@/lib/opencode/client';
import { useTraySync } from './useTraySync';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { getPinnedSessionKey } from '@/lib/sessionPins';
import { EMPTY_SIDEBAR_SECTION_FILTER } from '@/lib/sidebarSections';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useI18nStore } from '@/lib/i18n';
import { dict as germanDictionary } from '@/lib/i18n/messages/de';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useUIStore } from '@/stores/useUIStore';
import { quotaScopeKey, quotaScopeOf, useQuotaStore, type QuotaScope } from '@/stores/useQuotaStore';

const seedScope = (partial: Partial<QuotaScope>) => useQuotaStore.setState((state) => ({
  scopes: { ...state.scopes, [quotaScopeKey(null)]: { ...quotaScopeOf(state), ...partial } },
}));
import type { ProviderResult } from '@/types/quota';
import { applyBackgroundShellEvents } from '@/sync/background-shells';
import { replaceGlobalSessionStatusById, setSessionParentResolver } from '@/sync/global-session-status';
import {
  applyGlobalBlockingRequestEvents,
  applyWaitingPageEvent,
  readHostBlockingRequestsSnapshot,
  resetGlobalBlockingRequests,
} from '@/sync/global-blocking-requests';

const session = (id: string, parentID?: string, directory = '/project', projectID = 'project'): Session => ({
  id, parentID, projectID, directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});

const leadAsking = (ids: string[], answered: string[] = []) => ({ openchamber: { lead: {
  at: 1, answered, digest: { questions: ids.map((id) => ({ id, title: `Title ${id}`, about: '', question: '', options: [], at: 7 })), updatedAt: 7 },
} } });

const Harness = () => {
  useTraySync();
  return null;
};

const flush = () => act(async () => {
  jest.advanceTimersByTime(500);
});

const originalHomeInfo = opencodeClient.getFilesystemHomeInfo;
opencodeClient.getFilesystemHomeInfo = async () => ({ home: '/home' });
await ensureChatsRootDirectory();
opencodeClient.getFilesystemHomeInfo = originalHomeInfo;

describe('Dock badge with the macOS menu bar disabled', () => {
  let dom: Window;
  let root: Root;
  const counts: number[] = [];
  const unreadLists: { id: string; title: string; directory: string }[][] = [];
  const trayLists: string[][] = [];
  let listenerCount = 0;
  let intervalCount = 0;
  const invoke = async (command: string, args?: { dockBadgeCount?: number; dockUnreadSessions?: { id: string; title: string; directory: string }[]; sessions?: { id: string }[] }) => {
    if (command === 'desktop_tray_actions_ready') return null;
    expect(command).toBe('desktop_tray_update');
    if (args?.dockBadgeCount !== undefined) counts.push(args.dockBadgeCount);
    if (args?.sessions) trayLists.push(args.sessions.map((item) => item.id));
    if (args?.dockUnreadSessions) unreadLists.push(args.dockUnreadSessions);
    return null;
  };
  const listen = async (event: string) => { if (event === 'openchamber:tray-action') listenerCount += 1; return () => {}; };
  const intervals = () => { intervalCount += 1; return 1; };
  let clock = 1;
  const patchSession = (id: string, patch: (time: Session['time']) => Session['time']) => useGlobalSessionsStore.setState((state) => ({
    activeSessions: state.activeSessions.map((item) => (item.id === id ? { ...item, time: patch(item.time) } : item)),
  }));
  // A turn ends: OpenCode stamps `time.idle`, which leaves the session unread.
  const finishTurn = (id: string) => patchSession(id, (time) => ({ ...time, idle: ++clock }));
  const view = (id: string) => patchSession(id, (time) => ({ ...time, viewed: time.idle }));
  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    jest.useFakeTimers();
    Object.assign(dom, {
      __OPENCHAMBER_PLATFORM__: 'darwin',
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: false },
      __OPENCHAMBER_DESKTOP__: { invoke, listen },
      setInterval: intervals,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    Object.assign(globalThis, {
      window: dom, document: dom.document, navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    useProjectsStore.setState({ projects: [{ id: 'project', path: '/project' }] });
    useGlobalSessionsStore.setState({ activeSessions: [session('root'), session('child', 'root')] });
    useUIStore.setState({ dockBadgeEnabled: true, notifyOnSubtasks: false, sessionWorkEnabled: true });
    useSessionDisplayStore.setState({ showChatsSection: true, showPinnedSection: true, showWorkSection: true });
    counts.length = 0;
    unreadLists.length = 0;
    trayLists.length = 0;
    listenerCount = 0;
    intervalCount = 0;
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useProjectsStore.setState({ projects: [] });
    jest.useRealTimers();
    await dom.happyDOM.close();
  });

  test('counts only chats the sidebar lists, so every count can be cleared', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        session('root'),
        session('elsewhere', undefined, '/tmp/eval-run'),
        { ...session('btw-fork'), metadata: { openchamber: { kind: 'btw', originalSessionID: 'root' } } },
        { ...session('archived'), time: { created: 1, updated: 1, archived: 5 } },
      ],
    });
    for (const id of ['root', 'elsewhere', 'btw-fork', 'archived']) finishTurn(id);
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([1]);
    expect(unreadLists.at(-1)).toEqual([{ id: 'root', title: 'root', directory: '/project' }]);
    // Removing the project takes its sessions out of the sidebar and the count.
    useProjectsStore.setState({ projects: [] });
    await flush();
    expect(counts).toEqual([1, 0]);
  });

  test('counts a chat while the Chats section is shown', async () => {
    useProjectsStore.setState({ projects: [{ id: 'moved-chat', path: '/tmp/chats' }] });
    // Pinned and in work: In work leaves chats out, and with Pinned hidden too it has no row.
    useGlobalSessionsStore.setState({
      activeSessions: [{
        ...session('chat', undefined, '/tmp/chats', CHAT_DRAFT_PROJECT_ID),
        metadata: { openchamber: { pinned: { at: 1 }, work: { state: 'open' } } },
      }],
    });
    useSessionDisplayStore.setState({ showChatsSection: false, showPinnedSection: false });
    finishTurn('chat');
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([0]);
    useSessionDisplayStore.setState({ showChatsSection: true });
    await flush();
    expect(counts).toEqual([0, 1]);
  });

  describe('a pinned chat with the Chats section hidden', () => {
    const chatDir = '/home/.config/openchamber/chats/2026-10-26/session-1';
    const pinnedChat = (list?: string) => {
      useGlobalSessionsStore.setState({
        activeSessions: [{
          ...session('chat', undefined, chatDir, CHAT_DRAFT_PROJECT_ID),
          metadata: { openchamber: { pinned: list ? { at: 1, list } : { at: 1 } } },
        }],
      });
      const pinKey = getPinnedSessionKey(getRuntimeKey(), chatDir, 'chat');
      useSessionPinnedStore.setState({ ids: new Set(pinKey ? [pinKey] : []) });
      finishTurn('chat');
    };
    const namedSection = (id: string, pins: string[]) => ({
      kind: 'custom' as const, id, name: id, grouping: 'time' as const,
      filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, pins }, claims: false, hideWhenEmpty: true,
    });
    let savedSections: ReturnType<typeof useSessionDisplayStore.getState>['sections'];
    beforeEach(() => {
      savedSections = useSessionDisplayStore.getState().sections;
      useSessionDisplayStore.setState({ showChatsSection: false });
    });
    afterEach(() => {
      useSessionPinnedStore.setState({ ids: new Set() });
      useSessionDisplayStore.setState({ sections: savedSections, hiddenSections: [] });
    });

    test('counts once while Pinned lists it, and opening it clears the entry', async () => {
      pinnedChat();
      await act(async () => root.render(<Harness />));
      expect(counts).toEqual([1]);
      expect(unreadLists.at(-1)).toEqual([{ id: 'chat', title: 'chat', directory: chatDir }]);
      // Shown under Chats as well, it still counts once.
      useSessionDisplayStore.setState({ showChatsSection: true });
      await flush();
      expect(counts).toEqual([1]);
      view('chat');
      await flush();
      expect(counts).toEqual([1, 0]);
      expect(unreadLists.at(-1)).toEqual([]);
    });

    test('drops out when Pinned is hidden and no pin section lists it', async () => {
      pinnedChat();
      useSessionDisplayStore.setState({ showPinnedSection: false });
      await act(async () => root.render(<Harness />));
      expect(counts).toEqual([0]);
    });

    test('counts a chat in a named list only while a visible section matches that list', async () => {
      pinnedChat('later');
      useSessionDisplayStore.setState({ sections: [...savedSections, namedSection('other', ['elsewhere'])] });
      await act(async () => root.render(<Harness />));
      // A named list is not the default Pinned list, and the only section asks for another list.
      expect(counts).toEqual([0]);
      useSessionDisplayStore.setState({ sections: [...savedSections, namedSection('later-section', ['later'])] });
      await flush();
      expect(counts).toEqual([0, 1]);
      expect(unreadLists.at(-1)?.map((entry) => entry.id)).toEqual(['chat']);
      useSessionDisplayStore.setState({ hiddenSections: ['later-section'] });
      await flush();
      expect(counts).toEqual([0, 1, 0]);
    });

    const activitySection = (id: string, filter: Partial<typeof EMPTY_SIDEBAR_SECTION_FILTER>) => ({
      ...namedSection(id, ['later']), filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, pins: ['later'], ...filter },
    });

    test('reads an archived subtask as the chat activity, as the sidebar does', async () => {
      pinnedChat('later');
      useGlobalSessionsStore.setState({
        archivedSessions: [{ ...session('subtask', 'chat', chatDir, CHAT_DRAFT_PROJECT_ID), time: { created: 1, updated: Date.now(), archived: Date.now() } }],
      });
      useSessionDisplayStore.setState({ sections: [...savedSections, activitySection('today', { activity: 'today' })] });
      try {
        await act(async () => root.render(<Harness />));
        expect(counts).toEqual([1]);
      } finally {
        useGlobalSessionsStore.setState({ archivedSessions: [] });
      }
    });

    test('drops a chat from a Today pin section once the day passes', async () => {
      const lateEvening = new Date();
      lateEvening.setHours(23, 30, 0, 0);
      setSystemTime(lateEvening);
      try {
        pinnedChat('later');
        useGlobalSessionsStore.setState((state) => ({
          activeSessions: state.activeSessions.map((item) => ({ ...item, time: { ...item.time, updated: lateEvening.getTime() } })),
        }));
        useSessionDisplayStore.setState({ sections: [...savedSections, activitySection('today', { activity: 'today' })] });
        await act(async () => root.render(<Harness />));
        expect(counts).toEqual([1]);
        await act(async () => {
          jest.advanceTimersByTime(31 * 60_000);
        });
        expect(counts).toEqual([1, 0]);
        expect(intervalCount).toBe(0);
      } finally {
        setSystemTime();
      }
    });

    test("counts a lead chat in a Needs answer pin section while its question is open", async () => {
      pinnedChat('later');
      useSessionDisplayStore.setState({ sections: [...savedSections, activitySection('asks', { states: ['needs-answer'] })] });
      const ask = (answered: string[]) => useGlobalSessionsStore.setState((state) => ({
        activeSessions: state.activeSessions.map((item) => (item.id === 'chat'
          ? { ...item, metadata: { openchamber: { pinned: { at: 1, list: 'later' }, ...leadAsking(['license'], answered).openchamber } } } : item)),
      }));
      await act(async () => root.render(<Harness />));
      ask([]);
      await flush();
      ask(['license@7']);
      await flush();
      expect(counts).toEqual([0, 1, 0]);
    });

    test('counts a chat in a Needs answer pin section when its question arrives', async () => {
      pinnedChat('later');
      useSessionDisplayStore.setState({ sections: [...savedSections, activitySection('asks', { states: ['needs-answer'] })] });
      try {
        await act(async () => root.render(<Harness />));
        expect(counts).toEqual([0]);
        applyGlobalBlockingRequestEvents(chatDir, [
          { type: 'permission.asked', properties: { id: 'ask', sessionID: 'chat', action: 'bash', resources: ['ls'] } },
        ]);
        await flush();
        expect(counts).toEqual([0, 1]);
      } finally {
        resetGlobalBlockingRequests();
      }
    });
  });

  test('never counts an unregistered destination through the Pinned or In work zones', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        { ...session('in-work', undefined, '/tmp/eval-run'), metadata: { openchamber: { work: { state: 'open' } } } },
        { ...session('pinned', undefined, '/tmp/eval-run'), metadata: { openchamber: { pinned: { at: 1 } } } },
      ],
    });
    useSessionDisplayStore.setState({ showPinnedSection: false, showWorkSection: false });
    finishTurn('in-work');
    finishTurn('pinned');
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([0]);
    useSessionDisplayStore.setState({ showPinnedSection: true });
    await flush();
    expect(counts).toEqual([0]);
    useSessionDisplayStore.setState({ showWorkSection: true });
    await flush();
    expect(counts).toEqual([0]);
    // Turning the work feature off hides the In work zone too.
    useUIStore.setState({ sessionWorkEnabled: false });
    await flush();
    expect(counts).toEqual([0]);
  });

  test('publishes unread chats and respects the badge toggle without tray timers', async () => {
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([0]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1]);
    useUIStore.setState({ dockBadgeEnabled: false });
    await flush();
    expect(counts).toEqual([0, 1, 0]);
    expect(unreadLists.at(-1)).toEqual([]);
    useUIStore.setState({ dockBadgeEnabled: true });
    await flush();
    expect(counts).toEqual([0, 1, 0, 1]);
    view('root');
    await flush();
    expect(counts).toEqual([0, 1, 0, 1, 0]);
    expect(intervalCount).toBe(0);
    expect(listenerCount).toBe(1);
  });

  test('never counts a subtask and reconciles global session membership', async () => {
    useUIStore.setState({ notifyOnSubtasks: true });
    finishTurn('child');
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([0]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1]);
    useGlobalSessionsStore.setState({ activeSessions: [] });
    await flush();
    expect(counts).toEqual([0, 1, 0]);
  });

  test('counts a session idling on background work only when that work ends', async () => {
    const started: SyncEvent = {
      type: 'shell.started',
      properties: { shell: { id: 'sh_1', sessionID: 'root', command: 'sleep 300', file: '/tmp/sh_1.out', startedAt: 1 } },
    };
    const ended: SyncEvent = { type: 'shell.ended', properties: { shellID: 'sh_1', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 2 } };
    await act(async () => root.render(<Harness />));

    applyBackgroundShellEvents('/project', [started]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0]);
    applyBackgroundShellEvents('/project', [ended]);
    await flush();
    expect(counts).toEqual([0, 1]);

    view('root');
    await flush();
    setSessionParentResolver((id) => (id === 'child' ? 'root' : undefined));
    replaceGlobalSessionStatusById(new Map([['child', { directory: '/project', status: { type: 'busy' } }]]));
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1, 0]);
    replaceGlobalSessionStatusById(new Map());
    await flush();
    expect(counts).toEqual([0, 1, 0, 1]);

    view('root');
    await flush();
    applyBackgroundShellEvents('/project', [{
      type: 'shell.started',
      properties: { shell: { id: 'sh_child', sessionID: 'child', command: 'sleep 300', file: '/tmp/sh_child.out', startedAt: 1 } },
    }]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1, 0, 1, 0]);
    applyBackgroundShellEvents('/project', [{
      type: 'shell.ended',
      properties: { shellID: 'sh_child', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 2 },
    }]);
    await flush();
    expect(counts).toEqual([0, 1, 0, 1, 0, 1]);
    setSessionParentResolver(() => undefined);
  });

  test('coalesces unread updates and cancels pending updates on unmount', async () => {
    await act(async () => root.render(<Harness />));
    finishTurn('root');
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1]);
    view('root');
    await act(async () => root.unmount());
    await flush();
    expect(counts).toEqual([0, 1]);
    finishTurn('root');
    await flush();
    expect(counts).toEqual([0, 1]);
  });

  test('counts all unread chats at startup, beyond the tray menu limit', async () => {
    const sessions = Array.from({ length: 25 }, (_, index) => session(`root-${index}`));
    useGlobalSessionsStore.setState({ activeSessions: sessions });
    for (const item of sessions) finishTurn(item.id);
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([25]);
    expect(unreadLists.at(-1)?.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `root-${24 - index}`),
    );
  });

  test('lists the most recent chats first in the tray menu, up to its limit', async () => {
    Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: true } });
    const order = [7, 29, 3, 18, 0, 25, 11, 22, 14, 5, 27, 9, 20, 1, 16, 24, 6, 13, 28, 2, 19, 10, 26, 4, 15, 21, 8, 23, 12, 17];
    useGlobalSessionsStore.setState({
      activeSessions: order.map((rank) => ({ ...session(`root-${rank}`), time: { created: 1, updated: 100 + rank } })),
    });
    await act(async () => root.render(<Harness />));
    expect(trayLists.at(-1)).toEqual(Array.from({ length: 20 }, (_, index) => `root-${29 - index}`));
  });

  test('keeps the dock unread list in snapshots with the tray enabled too', async () => {
    Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: true } });
    finishTurn('root');
    await act(async () => root.render(<Harness />));
    expect(unreadLists.at(-1)).toEqual([{ id: 'root', title: 'root', directory: '/project' }]);
    expect(counts.at(-1)).toBe(1);
  });

  test('starts with a cleared badge when both controls are disabled', async () => {
    finishTurn('root');
    useUIStore.setState({ dockBadgeEnabled: false });
    await act(async () => root.render(<Harness />));
    expect(counts).toEqual([0]);
    expect(intervalCount).toBe(0);
    expect(listenerCount).toBe(1);
  });

  test('does not publish desktop state outside Electron', async () => {
    Object.assign(dom, { __OPENCHAMBER_ELECTRON__: undefined });
    await act(async () => root.render(<Harness />));
    finishTurn('root');
    await flush();
    expect(counts).toEqual([]);
    expect(intervalCount).toBe(0);
    expect(listenerCount).toBe(0);
  });
});

// #4698: the tray drops "Allow always" when a permission carries no save
// patterns, so every approval source has to carry the flag. The cross-directory
// index feeds the tray from two inputs — live events and the host seed — and the
// seed is the one that arrives already parsed.
describe('tray approvals carry whether a permission can be remembered', () => {
  const previousProjects = useProjectsStore.getState().projects;
  let dom: Window;
  let root: Root;
  const snapshots: Array<{ approvals?: Array<{ id: string; canSave: boolean }>; instanceName?: string }> = [];
  const invoke = async (command: string, args?: { approvals?: Array<{ id: string; canSave: boolean }> }) => {
    if (command === 'desktop_tray_update') snapshots.push(args as never);
    return null;
  };
  const listen = async () => () => {};
  const canSaveById = () => Object.fromEntries(
    (snapshots.at(-1)?.approvals ?? []).map((a) => [a.id, a.canSave]),
  );

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    jest.useFakeTimers();
    Object.assign(dom, {
      __OPENCHAMBER_PLATFORM__: 'darwin',
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: true },
      __OPENCHAMBER_DESKTOP__: { invoke, listen },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      setInterval: globalThis.setInterval,
      clearInterval: globalThis.clearInterval,
    });
    Object.assign(globalThis, {
      window: dom, document: dom.document, navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    resetGlobalBlockingRequests();
    useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo' }, { id: 'unopened', path: '/unopened' }] });
    useGlobalSessionsStore.setState({ activeSessions: [session('root')] });
    useUIStore.setState({ dockBadgeEnabled: true, notifyOnSubtasks: false });
    snapshots.length = 0;
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    resetGlobalBlockingRequests();
    useProjectsStore.setState({ projects: previousProjects });
    jest.useRealTimers();
    await dom.happyDOM.close();
  });

  test('a live ask keeps its save patterns through to the tray', async () => {
    await act(async () => root.render(<Harness />));
    applyGlobalBlockingRequestEvents('/repo', [
      { type: 'permission.asked', properties: { id: 'live-save', sessionID: 'root', action: 'bash', resources: ['git status'], save: ['git *'] } },
      { type: 'permission.asked', properties: { id: 'live-once', sessionID: 'root', action: 'bash', resources: ['rm -rf tmp'] } },
    ]);
    await flush();

    expect(canSaveById()).toEqual({ 'live-save': true, 'live-once': false });
  });

  test('updates the local instance label when the language changes', async () => {
    const original = useI18nStore.getState().dictionary;
    try {
      await act(async () => root.render(<Harness />));
      await flush();
      expect(snapshots.at(-1)?.instanceName).toBe('Local OpenChamber');
      useI18nStore.setState({ dictionary: germanDictionary });
      await flush();
      expect(snapshots.at(-1)?.instanceName).toBe('Lokales OpenChamber');
    } finally {
      useI18nStore.setState({ dictionary: original });
    }
  });

  test('a seeded ask does too, so an unopened directory does not lose the option', async () => {
    await act(async () => root.render(<Harness />));
    await readHostBlockingRequestsSnapshot(async () => ({
      sessions: {},
      pending: { root: {
        permissions: [
          { id: 'seed-save', sessionID: 'root', action: 'bash', resources: ['git status'], save: ['git *'] },
          { id: 'seed-once', sessionID: 'root', action: 'bash', resources: ['rm -rf tmp'] },
        ],
        forms: [],
        pages: [],
      } },
      serverTime: 0,
    }), () => '/unopened');
    await flush();

    expect(canSaveById()).toEqual({ 'seed-save': true, 'seed-once': false });
  });

  test('a complete host snapshot removes an answered page from tray approvals', async () => {
    await act(async () => root.render(<Harness />));
    applyWaitingPageEvent({
      type: 'openchamber.page-waiting',
      properties: { sessionID: 'root', directory: '/repo', page: { id: 'answered-page', title: 'Services page binding' } },
    }, () => null);
    await flush();
    expect(canSaveById()).toEqual({ 'answered-page': false });

    await readHostBlockingRequestsSnapshot(async () => ({ sessions: {}, pending: {}, serverTime: Date.now() }), () => '/repo');
    await flush();
    expect(canSaveById()).toEqual({});
  });
});

describe('tray usage names the account its meters belong to', () => {
  let dom: Window;
  let root: Root;
  const previousQuota = useQuotaStore.getState();
  const groups: Array<Array<{ provider: string; account: string | null }>> = [];
  const invoke = async (command: string, args?: { usage?: { groups: Array<{ provider: string; account: string | null }> } }) => {
    if (command === 'desktop_tray_update') groups.push(args?.usage?.groups ?? []);
    return null;
  };
  const listen = async () => () => {};
  const goResult = (accountLabel: string): ProviderResult => ({
    providerId: 'opencode-go', providerName: 'OpenCode Go', ok: true, configured: true, accountLabel, fetchedAt: 1,
    usage: { windows: { '5h': {
      usedPercent: 25, remainingPercent: 75, windowSeconds: 18_000, resetAfterSeconds: null,
      resetAt: null, resetAtFormatted: null, resetAfterFormatted: null,
    } } },
  });

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    jest.useFakeTimers();
    Object.assign(dom, {
      __OPENCHAMBER_PLATFORM__: 'darwin',
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: true },
      __OPENCHAMBER_DESKTOP__: { invoke, listen },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      setInterval: globalThis.setInterval,
      clearInterval: globalThis.clearInterval,
    });
    Object.assign(globalThis, {
      window: dom, document: dom.document, navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    // Already loaded for this runtime, so mounting the tray starts no quota read.
    seedScope({ loadedRuntimeKey: getRuntimeKey(), results: [] });
    useQuotaStore.setState({ savedDropdownProviderIds: ['opencode-go'] });
    groups.length = 0;
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useQuotaStore.setState(previousQuota, true);
    jest.useRealTimers();
    await dom.happyDOM.close();
  });

  test('a switch between accounts with equal meters still reaches the tray', async () => {
    await act(async () => root.render(<Harness />));
    seedScope({ results: [goResult('outlook')] });
    await flush();
    expect(groups.at(-1)).toMatchObject([{ provider: 'OpenCode Go', account: 'outlook' }]);

    seedScope({ results: [goResult('solar tool')] });
    await flush();
    expect(groups.at(-1)).toMatchObject([{ provider: 'OpenCode Go', account: 'solar tool' }]);
  });

  test('a Codex sign-in email stays out of the tray heading', async () => {
    useQuotaStore.setState({ savedDropdownProviderIds: ['codex'] });
    await act(async () => root.render(<Harness />));
    seedScope({ results: [{ ...goResult('cli@example.com'), providerId: 'codex', providerName: 'Codex' }] });
    await flush();
    expect(groups.at(-1)).toMatchObject([{ provider: 'Codex', account: null }]);
  });
});

type TraySnapshotForTest = {
  sessions?: Array<{ id: string }>;
  approvals?: Array<{ id: string }>;
  dockBadgeCount?: number;
};

// The tray is a short recent-work list, so it names the sessions the sidebar
// can show. A session whose directory belongs to no configured project (an
// eval run in /tmp, say) has no row there; it must not take a tray slot or a
// place in the dock badge, which the user could never clear.
describe('Tray sessions follow the configured projects', () => {
  let dom: Window;
  let root: Root;
  const snapshots: TraySnapshotForTest[] = [];
  const invoke = async (command: string, args?: TraySnapshotForTest) => {
    if (command === 'desktop_tray_update') snapshots.push(args ?? {});
    return null;
  };
  const listen = async () => () => {};
  const lastSnapshot = () => snapshots.at(-1);

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    jest.useFakeTimers();
    Object.assign(dom, {
      __OPENCHAMBER_PLATFORM__: 'darwin',
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron', trayEnabled: true },
      __OPENCHAMBER_DESKTOP__: { invoke, listen },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      setInterval: globalThis.setInterval,
      clearInterval: globalThis.clearInterval,
    });
    Object.assign(globalThis, {
      window: dom, document: dom.document, navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    resetGlobalBlockingRequests();
    useProjectsStore.setState({ projects: [{ id: 'project', path: '/project' }] });
    useGlobalSessionsStore.setState({
      activeSessions: [
        session('in-project'),
        session('elsewhere', undefined, '/tmp/eval-run'),
      ],
    });
    useUIStore.setState({ dockBadgeEnabled: true, notifyOnSubtasks: false });
    useSessionDisplayStore.setState({ showChatsSection: true, showPinnedSection: true, showWorkSection: true });
    snapshots.length = 0;
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    resetGlobalBlockingRequests();
    useProjectsStore.setState({ projects: [] });
    useSessionUIStore.setState({ availableWorktreesByProject: new Map() });
    jest.useRealTimers();
    await dom.happyDOM.close();
  });

  test('lists a project session but not one from an unconfigured directory', async () => {
    // Both finished a turn nobody has viewed yet; only the listed one counts.
    useGlobalSessionsStore.setState((state) => ({
      activeSessions: state.activeSessions.map((item) => ({ ...item, time: { ...item.time, idle: 2 } })),
    }));
    await act(async () => root.render(<Harness />));
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id)).toEqual(['in-project']);
    expect(lastSnapshot()?.dockBadgeCount).toBe(1);
  });

  test('keeps a managed chat and an isolated space session', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        session('chat', undefined, '/home/.config/openchamber/chats/2026-10-26/session-1', CHAT_DRAFT_PROJECT_ID),
        session('space', undefined, '/spaces/a1b2c3d4e5f6/app'),
        session('elsewhere', undefined, '/tmp/eval-run'),
      ],
    });
    await act(async () => root.render(<Harness />));
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id).sort()).toEqual(['chat', 'space']);
    // With the Chats section hidden the tray still lists the chat.
    useSessionDisplayStore.setState({ showChatsSection: false });
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id).sort()).toEqual(['chat', 'space']);
  });

  test('keeps a session inside a configured project worktree', async () => {
    // Managed worktrees live outside the project root, so only the worktree
    // map can resolve this directory; a path under /project would pass on the
    // project-prefix rule alone and pin nothing.
    useSessionUIStore.setState({
      availableWorktreesByProject: new Map([
        ['/project', [{ path: '/opencode-worktrees/run-1', projectDirectory: '/project', branch: 'run-1', label: 'run-1' }]],
      ]),
    });
    useGlobalSessionsStore.setState({
      activeSessions: [
        session('in-worktree', undefined, '/opencode-worktrees/run-1'),
        session('elsewhere', undefined, '/tmp/eval-run'),
      ],
    });
    await act(async () => root.render(<Harness />));
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id)).toEqual(['in-worktree']);
  });

  test('hides in-work and pinned sessions until their destination is registered', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        { ...session('in-work', undefined, '/tmp/removed'), metadata: { openchamber: { work: { state: 'open' } } } },
        session('pinned', undefined, '/tmp/removed-too'),
        session('elsewhere', undefined, '/tmp/eval-run'),
      ],
    });
    const pinKey = getPinnedSessionKey(getRuntimeKey(), '/tmp/removed-too', 'pinned');
    useSessionPinnedStore.setState({ ids: new Set(pinKey ? [pinKey] : []) });
    await act(async () => root.render(<Harness />));
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id)).toEqual([]);
    // Hidden sections cannot admit an unregistered destination either.
    useSessionDisplayStore.setState({ showPinnedSection: false, showWorkSection: false });
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id)).toEqual([]);
    useSessionPinnedStore.setState({ ids: new Set() });
  });

  test('drops a /btw fork, which the sidebar never lists', async () => {
    useGlobalSessionsStore.setState({
      activeSessions: [
        session('in-project'),
        { ...session('btw-fork'), metadata: { openchamber: { kind: 'btw', originalSessionID: 'in-project' } } },
      ],
    });
    await act(async () => root.render(<Harness />));
    await flush();
    expect(lastSnapshot()?.sessions?.map((entry) => entry.id)).toEqual(['in-project']);
  });

  test('hides a pending approval from an unregistered session destination', async () => {
    await act(async () => root.render(<Harness />));
    applyGlobalBlockingRequestEvents('/tmp/eval-run', [
      { type: 'permission.asked', properties: { id: 'orphan-ask', sessionID: 'elsewhere', action: 'bash', resources: ['rm -rf tmp'] } },
    ]);
    await flush();
    expect(lastSnapshot()?.approvals?.map((entry) => entry.id)).toEqual([]);
  });
});
