import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { connectMobileWorkspaceOpener } from '@/lib/mobileWorkspaceTabs';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { shownContextModes } from '@/lib/workspace/zones';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { extensionToastAction } from './extension-toast-action.ts';
import { extensionLinkLeavesDirtyPage, openExtensionFromLink } from './open-extension-from-link.ts';
import {
  cancelGuestPageLeave,
  clearGuestPageDirty,
  confirmGuestPageLeave,
  requestGuestPageLeave,
  runAfterGuestPageLeave,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} from './page-dirty.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';
import { startIdleClock } from '@/test/idle-clock';

let restoreClock: () => void = () => undefined;
beforeEach(() => { restoreClock = startIdleClock(); });
afterEach(() => restoreClock());

const baseGuest = (overrides: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id: 'codex-forecast',
  name: 'Codex Forecast',
  icon: 'notification-3',
  enabled: true,
  entry: 'panel/index.html',
  capabilities: { requested: ['notify'], granted: ['notify'] },
  ...overrides,
});

beforeEach(() => {
  useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
});

afterEach(() => {
  cancelGuestPageLeave();
  useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  useUIStore.setState({ openGuestPageId: null, isSettingsDialogOpen: false, contextPanelByDirectory: {} });
  useDirectoryStore.setState({ currentDirectory: '' });
  useProjectsStore.setState({ projects: [], activeProjectId: null, hasServerSnapshot: false, serverSnapshotFailed: false });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, availableWorktreesByProject: new Map() });
});

describe('openExtensionFromLink', () => {
  test('opens an approved extension full-screen page when it declares one and closes Settings', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([baseGuest({ pageEntry: 'page/index.html' })], runtimeKey);
    useUIStore.setState({ isSettingsDialogOpen: true, openGuestPageId: null });

    expect(await openExtensionFromLink('codex-forecast')).toBe(true);
    expect(useUIStore.getState().openGuestPageId).toBe('codex-forecast');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
  });

  test('opens an approved extension rail panel when it has no page', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([baseGuest()], runtimeKey);
    useDirectoryStore.setState({ currentDirectory: '/work/repo' });

    expect(await openExtensionFromLink('codex-forecast')).toBe(true);
    const ui = useUIStore.getState();
    expect(ui.openGuestPageId).toBeNull();
    expect(shownContextModes(ui.contextPanelByDirectory['/work/repo'], ui.contextSurfaceZones).has('plugin:codex-forecast')).toBe(true);
  });

  test('uses the active session directory and owning project scope for folder-restricted panel extensions in linked worktrees', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([baseGuest({ folders: ['/work/repo'] })], runtimeKey);
    useDirectoryStore.setState({ currentDirectory: '/other/folder' });
    useProjectsStore.setState({
      projects: [{ id: 'proj-1', path: '/work/repo', label: 'Repo', addedAt: 1, lastOpenedAt: 1 }],
      activeProjectId: 'proj-1',
    });
    useSessionUIStore.setState({
      currentSessionId: 'ses_1',
      currentSessionDirectory: '/tmp/worktrees/feature-a',
      availableWorktreesByProject: new Map([['/work/repo', [{ path: '/tmp/worktrees/feature-a', branch: 'feature-a', name: 'feature-a', label: 'feature-a', projectDirectory: '/work/repo' }]]]),
    });

    expect(await openExtensionFromLink('codex-forecast')).toBe(true);
    const ui = useUIStore.getState();
    expect(shownContextModes(ui.contextPanelByDirectory['/tmp/worktrees/feature-a'], ui.contextSurfaceZones).has('plugin:codex-forecast')).toBe(true);
  });

  test('refuses folder-restricted page extensions outside their folder and leaves Settings open for non-openable extensions', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([
      baseGuest({ id: 'scoped-page', pageEntry: 'page/index.html', folders: ['/work/repo'] }),
      baseGuest({ id: 'service-only', entry: undefined, pageEntry: undefined }),
    ], runtimeKey);
    useDirectoryStore.setState({ currentDirectory: '/other/folder' });
    useUIStore.setState({ isSettingsDialogOpen: true, openGuestPageId: null });

    expect(await openExtensionFromLink('scoped-page')).toBe(false);
    expect(await openExtensionFromLink('service-only')).toBe(false);
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
  });

  test('enforces phone opt-in on mobile runtime for pages and workspace panels', async () => {
    const runtimeKey = getRuntimeKey();
    const openedTabs: string[] = [];
    const disconnect = connectMobileWorkspaceOpener((request) => { openedTabs.push(request.tab); });
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const dom = new Window();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    try {
      useGuestsStore.getState().replaceCatalog([
        baseGuest({ id: 'phone-page', pageEntry: 'page/index.html', pageMobile: true }),
        baseGuest({ id: 'phone-panel', entry: 'panel/index.html', entryMobile: true }),
        baseGuest({ id: 'desktop-only', pageEntry: 'page/index.html', entry: 'panel/index.html' }),
      ], runtimeKey);

      expect(await openExtensionFromLink('desktop-only')).toBe(false);
      expect(await openExtensionFromLink('phone-page')).toBe(true);
      expect(useUIStore.getState().openGuestPageId).toBe('phone-page');

      expect(await openExtensionFromLink('phone-panel')).toBe(true);
      expect(openedTabs).toEqual(['plugin:phone-panel']);
    } finally {
      disconnect();
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('waits for MobileShell workspace opener registration when a cold-start catalog resolves before shell mount', async () => {
    const runtimeKey = getRuntimeKey();
    const openedTabs: string[] = [];
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const dom = new Window();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    let disconnect: (() => void) | null = null;
    try {
      useGuestsStore.getState().replaceCatalog([
        baseGuest({ id: 'cold-panel', entry: 'panel/index.html', entryMobile: true }),
      ], runtimeKey);

      const pending = openExtensionFromLink('cold-panel', { waitTimeoutMs: 2_000 });
      await Promise.resolve();
      await Promise.resolve();
      expect(openedTabs).toEqual([]);

      disconnect = connectMobileWorkspaceOpener((request) => { openedTabs.push(request.tab); });
      expect(await pending).toBe(true);
      expect(openedTabs).toEqual(['plugin:cold-panel']);
    } finally {
      disconnect?.();
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('waits for project directory scope on cold start and aborts if runtime switches during wait', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([baseGuest({ id: 'cold-rail', entry: 'panel/index.html' })], runtimeKey);

    const opening = openExtensionFromLink('cold-rail', { waitTimeoutMs: 2_000 });
    await Promise.resolve();
    await Promise.resolve();
    useProjectsStore.setState({
      projects: [{ id: 'proj-1', path: '/work/repo', label: 'Repo', addedAt: 1, lastOpenedAt: 1 }],
      activeProjectId: 'proj-1',
      hasServerSnapshot: true,
    });
    expect(await opening).toBe(true);
    const ui = useUIStore.getState();
    expect(shownContextModes(ui.contextPanelByDirectory['/work/repo'], ui.contextSurfaceZones).has('plugin:cold-rail')).toBe(true);

    // Switching runtimes while waiting cancels cleanly without opening on the new runtime.
    useProjectsStore.setState({ projects: [], activeProjectId: null, hasServerSnapshot: false, serverSnapshotFailed: false });
    const cancelled = openExtensionFromLink('cold-rail', { waitTimeoutMs: 2_000 });
    await Promise.resolve();
    await Promise.resolve();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.example', runtimeKey: 'host:other', clientToken: null });
    try {
      expect(await cancelled).toBe(false);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey, clientToken: null });
    }
  });

  test('tracks dirty fullscreen page leave accurately and honors an approved leave decision without prompting twice', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([
      baseGuest({ id: 'dirty-page', pageEntry: 'page/index.html' }),
      baseGuest({ id: 'other-page', pageEntry: 'page/index.html' }),
      baseGuest({ id: 'rail-panel', entry: 'panel/index.html' }),
    ], runtimeKey);
    useDirectoryStore.setState({ currentDirectory: '/work/repo' });
    useUIStore.setState({ openGuestPageId: 'dirty-page' });
    const token = Symbol('dirty-doc');
    setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true, reason: 'Unsaved edits' });
    try {
      expect(await extensionLinkLeavesDirtyPage('dirty-page')).toBe(false);
      expect(await extensionLinkLeavesDirtyPage('rail-panel')).toBe(false);
      expect(await extensionLinkLeavesDirtyPage('other-page')).toBe(true);
      expect(await extensionLinkLeavesDirtyPage('missing-ext')).toBe(false);

      const pendingDecision = requestGuestPageLeave();
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
      confirmGuestPageLeave();
      const decision = await pendingDecision;
      expect(decision.allowed).toBe(true);

      expect(await openExtensionFromLink('other-page', { leaveDecision: decision })).toBe(true);
      expect(useUIStore.getState().openGuestPageId).toBe('other-page');
      expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    } finally {
      clearGuestPageDirty(token);
    }
  });

  test('guards leaving an active dirty page directly when no leaveDecision is passed, including mobile panel fallback', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([
      baseGuest({ id: 'dirty-page', pageEntry: 'page/index.html', pageMobile: true }),
      baseGuest({ id: 'mobile-panel', entry: 'panel/index.html', entryMobile: true }),
    ], runtimeKey);
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const dom = new Window({ url: 'https://openchamber.local/mobile.html' });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    const openedTabs: string[] = [];
    const disconnect = connectMobileWorkspaceOpener((request, revalidate) => runAfterGuestPageLeave(() => {
      openedTabs.push(request.tab);
      return true;
    }, revalidate));
    const token = Symbol('mobile-dirty-doc');
    useUIStore.setState({ openGuestPageId: 'dirty-page', isSettingsDialogOpen: true });
    setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true });
    const waitForPending = () => new Promise<void>((resolve) => {
      if (useGuestPageDirtyStore.getState().pendingLeave) { resolve(); return; }
      const unsub = useGuestPageDirtyStore.subscribe((state) => {
        if (state.pendingLeave) { unsub(); resolve(); }
      });
    });

    try {
      const stayPromise = openExtensionFromLink('mobile-panel');
      await waitForPending();
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      cancelGuestPageLeave();
      expect(await stayPromise).toBe(false);
      expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
      expect(openedTabs).toEqual([]);

      const leavePromise = openExtensionFromLink('mobile-panel');
      await waitForPending();
      confirmGuestPageLeave();
      expect(await leavePromise).toBe(true);
      expect(useUIStore.getState().openGuestPageId).toBeNull();
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
      expect(openedTabs).toEqual(['plugin:mobile-panel']);
    } finally {
      disconnect();
      clearGuestPageDirty(token);
      cancelGuestPageLeave();
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      await dom.happyDOM.close();
    }
  });

  test('prepares an unprepared chat draft directory before opening a desktop rail panel so the panel stays on the effective directory', async () => {
    const runtimeKey = getRuntimeKey();
    const preparedDir = '/tmp/chats/2026-12-16/session-demo';
    const prevDraft = useSessionUIStore.getState().newSessionDraft;
    const prevPrepare = useSessionUIStore.getState().prepareChatDraftDirectory;
    let preparedCalls = 0;
    useGuestsStore.getState().replaceCatalog([baseGuest({ id: 'draft-panel', entry: 'panel/index.html' })], runtimeKey);
    useDirectoryStore.setState({ currentDirectory: '/work/repo' });
    useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: { ...prevDraft, open: true, target: 'chat', preparedChatDirectory: null, bootstrapPendingDirectory: null, directoryOverride: null },
      prepareChatDraftDirectory: async () => {
        preparedCalls += 1;
        useSessionUIStore.setState((state) => ({
          newSessionDraft: { ...state.newSessionDraft, preparedChatDirectory: preparedDir },
        }));
        return preparedDir;
      },
    });
    try {
      expect(await openExtensionFromLink('draft-panel')).toBe(true);
      expect(preparedCalls).toBe(1);
      const ui = useUIStore.getState();
      expect(shownContextModes(ui.contextPanelByDirectory[preparedDir], ui.contextSurfaceZones).has('plugin:draft-panel')).toBe(true);
    } finally {
      useSessionUIStore.setState({ newSessionDraft: prevDraft, prepareChatDraftDirectory: prevPrepare });
    }
  });

  test('a toast opens its extension only on the host that sent it, and prepares no chat folder on another one', async () => {
    const runtimeKey = getRuntimeKey();
    const prevDraft = useSessionUIStore.getState().newSessionDraft;
    const prevPrepare = useSessionUIStore.getState().prepareChatDraftDirectory;
    let preparedCalls = 0;
    const offer = (key: string) => {
      useGuestsStore.getState().resetForRuntimeSwitch(key);
      useGuestsStore.getState().replaceCatalog([baseGuest()], key);
    };
    const shown = () => {
      const ui = useUIStore.getState();
      return shownContextModes(ui.contextPanelByDirectory['/tmp/chats/new'], ui.contextSurfaceZones).has('plugin:codex-forecast');
    };
    useDirectoryStore.setState({ currentDirectory: '/work/repo' });
    useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: { ...prevDraft, open: true, target: 'chat', preparedChatDirectory: null, bootstrapPendingDirectory: null, directoryOverride: null },
      prepareChatDraftDirectory: async () => {
        preparedCalls += 1;
        useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, preparedChatDirectory: '/tmp/chats/new' } }));
        return '/tmp/chats/new';
      },
    });
    const switchTo = (key: string) => {
      switchRuntimeEndpoint({ apiBaseUrl: `https://${key.replace(':', '-')}.example`, runtimeKey: key, clientToken: null });
      offer(key);
    };
    try {
      switchTo('host:a');
      const action = extensionToastAction('codex-forecast');
      if (!action) throw new Error('expected an Open action');

      switchTo('host:b');
      await action.onClick();
      expect(preparedCalls).toBe(0);

      switchTo('host:a');
      const current = extensionToastAction('codex-forecast');
      if (!current) throw new Error('expected an Open action');
      const clicked = current.onClick();
      switchTo('host:b');
      await clicked;
      expect(preparedCalls).toBe(0);
      expect(shown()).toBe(false);

      await extensionToastAction('codex-forecast')?.onClick();
      expect(preparedCalls).toBe(1);
      expect(shown()).toBe(true);
      expect(extensionToastAction('NotKebab')).toBeUndefined();
    } finally {
      useSessionUIStore.setState({ newSessionDraft: prevDraft, prepareChatDraftDirectory: prevPrepare });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey, clientToken: null });
    }
  });

  test('an extension that leaves the catalog while the link waits prepares no chat folder', async () => {
    const runtimeKey = getRuntimeKey();
    const prevDraft = useSessionUIStore.getState().newSessionDraft;
    const prevPrepare = useSessionUIStore.getState().prepareChatDraftDirectory;
    let preparedCalls = 0;
    useGuestsStore.getState().replaceCatalog([baseGuest()], runtimeKey);
    const draft = { ...prevDraft, open: false, target: 'chat' as const, preparedChatDirectory: null, bootstrapPendingDirectory: null, directoryOverride: null };
    useSessionUIStore.setState({ newSessionDraft: draft, prepareChatDraftDirectory: async () => { preparedCalls += 1; return null; } });
    try {
      const opening = openExtensionFromLink('codex-forecast', { waitTimeoutMs: 2_000 });
      await Promise.resolve();
      await Promise.resolve();
      useGuestsStore.getState().replaceCatalog([], runtimeKey);
      useDirectoryStore.setState({ currentDirectory: '/work/repo' });
      useSessionUIStore.setState({ newSessionDraft: { ...draft, open: true } });
      expect(await opening).toBe(false);
      expect(preparedCalls).toBe(0);
    } finally {
      useSessionUIStore.setState({ newSessionDraft: prevDraft, prepareChatDraftDirectory: prevPrepare });
    }
  });

  test('refuses malformed ids, disabled extensions, and unapproved extensions', async () => {
    const runtimeKey = getRuntimeKey();
    useGuestsStore.getState().replaceCatalog([
      baseGuest({ id: 'disabled-ext', enabled: false, pageEntry: 'page/index.html' }),
      baseGuest({ id: 'unapproved-ext', capabilities: { requested: ['notify'], granted: [] }, pageEntry: 'page/index.html' }),
    ], runtimeKey);

    expect(await openExtensionFromLink('NotKebab')).toBe(false);
    expect(await openExtensionFromLink('../escape')).toBe(false);
    expect(await openExtensionFromLink('disabled-ext')).toBe(false);
    expect(await openExtensionFromLink('unapproved-ext')).toBe(false);
    expect(await openExtensionFromLink('missing-ext')).toBe(false);
    expect(useUIStore.getState().openGuestPageId).toBeNull();
  });
});
