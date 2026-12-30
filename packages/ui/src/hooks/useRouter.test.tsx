import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import { openSession } from '@/lib/router/openSessionFromRoute';
import { navigateFromNotification } from '@/lib/router/notificationNavigation';
import { pushRouteEntry } from '@/lib/router/backGuard';
import { applyVSCodeSessionNavigation, vscodeSessionNavigationSchema } from '@/apps/vscodeSessionNavigation';
import { opencodeClient } from '@/lib/opencode/client';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { endAppStart, isStartChat } from '@/sync/start-chat';
import {
  cancelGuestPageLeave,
  clearGuestPageDirty,
  confirmGuestPageLeave,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useRouter } from './useRouter';

const session = (id: string): Session => ({
  id, projectID: 'project', directory: '/project', title: id,
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
});
const parent = session('parent');
const fork: Session = {
  ...session('fork'), parentID: parent.id,
  metadata: { openchamber: { kind: 'btw', originalSessionID: parent.id } },
};
let dom: Window;
let root: Root;
let entries: { href: string; state: unknown }[];
let cursor: number;
let restoreHistory: () => void;
const originals = new Map<string, PropertyDescriptor | undefined>();
const Harness = () => { useRouter(); return null; };

beforeEach(() => {
  dom = new Window({ url: 'http://localhost/?session=previous' });
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator,
    CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  useProjectsStore.setState({ projects: [{ id: 'project', path: '/project' }] });
  useSessionUIStore.getState().setCurrentSession('previous', '/project');
  useUIStore.setState({ isSettingsDialogOpen: false });
  useGlobalSessionsStore.setState({
    activeSessions: [session('previous'), parent, fork], archivedSessions: [],
    entityById: new Map(), hasLoaded: true, status: 'ready',
  });
  useBtwStore.setState({ byParent: {} });
  // Happy DOM reloads documents on Back instead of emitting same-document popstate.
  // Keep native URL writes and model only the history traversal for this test.
  entries = [{ href: window.location.href, state: window.history.state }];
  cursor = 0;
  const push = window.history.pushState.bind(window.history);
  const replace = window.history.replaceState.bind(window.history);
  const pushSpy = spyOn(window.history, 'pushState').mockImplementation((state, unused, url) => {
    push(state, unused, url);
    entries.splice(++cursor, entries.length, { href: window.location.href, state });
  });
  const replaceSpy = spyOn(window.history, 'replaceState').mockImplementation((state, unused, url) => {
    replace(state, unused, url);
    entries[cursor] = { href: window.location.href, state };
  });
  const goSpy = spyOn(window.history, 'go').mockImplementation((delta = 0) => {
    const entry = entries[cursor + delta];
    if (!entry) return;
    cursor += delta;
    replace(entry.state, '', entry.href);
    window.dispatchEvent(new window.PopStateEvent('popstate', { state: entry.state }));
  });
  restoreHistory = () => { pushSpy.mockRestore(); replaceSpy.mockRestore(); goSpy.mockRestore(); };
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  restoreHistory();
  await dom.happyDOM.close();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  originals.clear();
});

const back = async () => {
  await act(async () => {
    window.history.go(-1);
  });
};

test('a cold notification open replaces the fork entry and one Back returns to the previous chat', async () => {
  await act(async () => root.render(<Harness />));
  const length = entries.length;
  await act(async () => openSession('fork', { directory: '/project' }));
  expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
  expect(window.location.search).toBe('?session=parent');
  expect(entries.length).toBe(length + 1);
  await back();
  expect(useSessionUIStore.getState().currentSessionId).toBe('previous');
  expect(window.location.search).toBe('?session=previous');
  // A store update after popstate must still create a fresh navigation entry.
  await act(async () => openSession('parent'));
  expect(window.location.search).toBe('?session=parent');
});

test('Back to an old fork URL normalizes it to the selected parent', async () => {
  window.history.replaceState({}, '', '/?session=fork');
  window.history.pushState({}, '', '/?session=previous');
  await act(async () => root.render(<Harness />));
  await back();
  expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
  expect(window.location.search).toBe('?session=parent');
  expect(useBtwStore.getState().byParent.parent?.collapsed).toBe(false);
});

test('repeated Back to a fork message link preserves its transcript and message target', async () => {
  window.history.replaceState({}, '', '/?session=fork&message=msg');
  window.history.pushState({}, '', '/?session=previous');
  await act(async () => root.render(<Harness />));

  for (let visit = 0; visit < 2; visit++) {
    await back();
    expect(useSessionUIStore.getState().currentSessionId).toBe('fork');
    expect(window.location.search).toBe('?session=fork&message=msg');
    expect(useBtwStore.getState().byParent.parent).toBeUndefined();
    await act(async () => openSession('previous'));
  }
});

test('initial fork message links retain their message target', async () => {
  window.history.replaceState({}, '', '/?session=fork&message=msg');
  await act(async () => root.render(<Harness />));
  expect(useSessionUIStore.getState().currentSessionId).toBe('fork');
  expect(window.location.search).toBe('?session=fork&message=msg');
});

test('the chat the page address names is the one text typed at the start belongs to', async () => {
  endAppStart();
  await act(async () => root.render(<Harness />));
  expect(isStartChat(getRuntimeKey(), 'previous')).toBe(true);
  await act(async () => openSession('parent'));
  expect(isStartChat(getRuntimeKey(), 'parent')).toBe(false);
});

test('a PWA notification normalizes the fork URL and preserves one-step Back', async () => {
  await act(async () => root.render(<Harness />));
  const length = entries.length;
  await act(async () => {
    expect(navigateFromNotification('http://localhost/?session=fork')).toBe(true);
  });
  expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
  expect(window.location.search).toBe('?session=parent');
  expect(entries.length).toBe(length + 1);
  expect(useBtwStore.getState().byParent.parent?.collapsed).toBe(false);
  await back();
  expect(useSessionUIStore.getState().currentSessionId).toBe('previous');
  expect(window.location.search).toBe('?session=previous');
});

for (const source of ['initial route', 'PWA notification']) {
  test(`Back during a cold ${source} preserves the previous chat`, async () => {
    if (source === 'PWA notification') {
      await act(async () => root.render(<Harness />));
    } else {
      window.history.pushState({}, '', '/?session=fork');
    }
    const snapshot = { activeSessions: [session('previous'), parent, fork], archivedSessions: [] };
    let resolveLoading!: (value: typeof snapshot) => void;
    const loading = new Promise<typeof snapshot>((resolve) => { resolveLoading = resolve; });
    const load = spyOn(useGlobalSessionsStore.getState(), 'loadSessions').mockImplementation(() => loading);
    // Before the list loads, opening an unknown link reads its folder from the server.
    const detail = spyOn(opencodeClient, 'getSessionUnscoped').mockResolvedValue(fork);
    useGlobalSessionsStore.setState({ activeSessions: [], entityById: new Map(), hasLoaded: false, status: 'loading' });
    try {
      await act(async () => {
        if (source === 'PWA notification') {
          expect(navigateFromNotification('http://localhost/?session=fork')).toBe(true);
        } else {
          root.render(<Harness />);
        }
      });
      expect(useSessionUIStore.getState().currentSessionId).toBe('fork');
      await back();
      expect(window.location.search).toBe('?session=previous');
      await act(async () => {
        useGlobalSessionsStore.setState({ ...snapshot, hasLoaded: true, status: 'ready' });
        resolveLoading(snapshot);
        await loading;
      });
      expect(useSessionUIStore.getState().currentSessionId).toBe('previous');
      expect(window.location.search).toBe('?session=previous');
      expect(entries[cursor]?.href).toBe('http://localhost/?session=previous');
    } finally {
      resolveLoading(snapshot);
      load.mockRestore();
      detail.mockRestore();
    }
  });
}

test('Settings opened while the initial session link is still loading stays open', async () => {
  window.history.replaceState({}, '', '/?session=fresh');
  const snapshot = { activeSessions: [session('previous'), session('fresh')], archivedSessions: [] };
  let resolveLoading!: (value: typeof snapshot) => void;
  const loading = new Promise<typeof snapshot>((resolve) => { resolveLoading = resolve; });
  const load = spyOn(useGlobalSessionsStore.getState(), 'loadSessions').mockImplementation(() => loading);
  const detail = spyOn(opencodeClient, 'getSessionUnscoped').mockResolvedValue(session('fresh'));
  useGlobalSessionsStore.setState({ hasLoaded: false, status: 'loading' });
  try {
    await act(async () => root.render(<Harness />));
    expect(useSessionUIStore.getState().currentSessionId).toBe('fresh');
    await act(async () => useUIStore.getState().setSettingsDialogOpen(true));
    await act(async () => {
      resolveLoading(snapshot);
      await loading;
    });
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
    expect(window.location.search).toContain('settings=');
    await act(async () => useUIStore.getState().setSettingsDialogOpen(false));
    expect(window.location.search).toBe('?session=fresh');
  } finally {
    resolveLoading(snapshot);
    load.mockRestore();
    detail.mockRestore();
  }
});

test('Back from Settings to a chat link closes Settings', async () => {
  window.history.replaceState({}, '', '/?session=previous');
  window.history.pushState({}, '', '/?session=previous&settings=general');
  await act(async () => root.render(<Harness />));
  expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
  await back();
  expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
});

test('the VS Code notification command selects the parent, expands its panel and opens chat', async () => {
  let view: unknown;
  window.addEventListener('openchamber:navigate', (event) => { view = (event as CustomEvent).detail; });
  useBtwStore.getState().setPanelState('parent', { collapsed: true });
  applyVSCodeSessionNavigation(vscodeSessionNavigationSchema.parse({ sessionId: ' fork ' }));
  await Promise.resolve();
  await Promise.resolve();
  expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
  expect(useBtwStore.getState().byParent.parent?.collapsed).toBe(false);
  expect(view).toEqual({ view: 'chat' });
  expect(vscodeSessionNavigationSchema.safeParse({ sessionId: ' ' }).success).toBe(false);
  expect(vscodeSessionNavigationSchema.safeParse(null).success).toBe(false);
  expect(vscodeSessionNavigationSchema.safeParse({ sessionId: 42 }).success).toBe(false);
  expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
});

test('session links from Back and notifications keep the dirty page open without asking', async () => {
  window.history.replaceState({}, '', '/?session=parent');
  window.history.pushState({}, '', '/?session=previous');
  useUIStore.setState({ openGuestPageId: 'dirty-page' });
  const token = Symbol('dirty-doc');
  setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey: getRuntimeKey(), dirty: true, reason: 'Unsaved rules' });
  try {
    await act(async () => root.render(<Harness />));

    await back();
    expect(useSessionUIStore.getState().currentSessionId).toBe('parent');
    expect(window.location.search).toBe('?session=parent');
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    await act(async () => {
      expect(navigateFromNotification('http://localhost/?session=previous')).toBe(true);
    });
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
    expect(useSessionUIStore.getState().currentSessionId).toBe('previous');
    expect(window.location.search).toBe('?session=previous');
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  } finally {
    clearGuestPageDirty(token);
    cancelGuestPageLeave();
    useUIStore.setState({ openGuestPageId: null });
  }
});

for (const hasPosition of [true, false] as const) {
  test(`Stay on Back preserves the workflow entry (position available: ${hasPosition})`, async () => {
    const workflow = '/?workflowDir=%2Fproject&workflowRun=run';
    window.history.replaceState({}, '', workflow);
    if (hasPosition) pushRouteEntry({}, '/?session=previous');
    else window.history.pushState({}, '', '/?session=previous');
    useUIStore.setState({ openGuestPageId: 'dirty-page' });
    const token = Symbol('dirty-doc');
    setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey: getRuntimeKey(), dirty: true });
    try {
      await act(async () => root.render(<Harness />));
      const originalEntries = entries.map(({ href }) => href);
      const [destination, forward] = entries;
      await back();
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
      await act(async () => cancelGuestPageLeave());
      expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
      expect(window.location.search).toBe('?session=previous');
      expect(entries.map(({ href }) => href)).toEqual(originalEntries);
      expect(entries[0]).toBe(destination);
      if (!hasPosition) expect(entries[1]).not.toBe(forward);
      expect(cursor).toBe(1);

      await back();
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
      await act(async () => confirmGuestPageLeave());
      expect(useUIStore.getState().openGuestPageId).toBeNull();
    } finally {
      clearGuestPageDirty(token);
      cancelGuestPageLeave();
      useUIStore.setState({ openGuestPageId: null });
    }
  });
}

test('extension notification routes guard leaving a dirty page and open the target extension after confirmation', async () => {
  const runtimeKey = getRuntimeKey();
  window.history.replaceState({}, '', '/?session=previous');
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([
    { id: 'dirty-page', name: 'Dirty Page', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
    { id: 'codex-forecast', name: 'Codex Forecast', icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } },
  ], runtimeKey);
  useUIStore.setState({ openGuestPageId: 'dirty-page' });
  const token = Symbol('dirty-ext');
  setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true });
  try {
    await act(async () => root.render(<Harness />));

    // Tapping a notification for the already-open dirty page keeps it open without prompting.
    await act(async () => {
      expect(navigateFromNotification('http://localhost/?extension=dirty-page')).toBe(true);
    });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');

    // Tapping a notification for another extension asks first; Stay keeps the dirty page.
    await act(async () => {
      expect(navigateFromNotification('http://localhost/?extension=codex-forecast')).toBe(true);
    });
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
    await act(async () => cancelGuestPageLeave());
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');

    // Confirming Leave opens the target extension page and normalizes the URL.
    await act(async () => {
      expect(navigateFromNotification('http://localhost/?extension=codex-forecast')).toBe(true);
    });
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
    await act(async () => { confirmGuestPageLeave(); await Promise.resolve(); });
    expect(useUIStore.getState().openGuestPageId).toBe('codex-forecast');
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(window.location.search).not.toContain('extension=');
  } finally {
    clearGuestPageDirty(token);
    cancelGuestPageLeave();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useUIStore.setState({ openGuestPageId: null });
  }
});

test('an extension link on the hosted mobile page keeps Settings, the dirty page and history on Stay or refusal, also while the catalog loads', async () => {
  const runtimeKey = getRuntimeKey();
  const guest = (id: string, enabled = true): InstalledGuest => ({ id, name: id, icon: 'notification-3', enabled, pageEntry: 'page/index.html', capabilities: { requested: ['notify'], granted: ['notify'] } });
  const guests = [guest('dirty-page'), guest('codex-forecast'), guest('paused-ext', false)];
  dom.happyDOM.setURL('http://localhost/mobile.html?extension=codex-forecast');
  entries = [{ href: window.location.href, state: window.history.state }];
  pushRouteEntry({}, '/mobile.html?session=previous&settings=home');
  const catalog = useGuestsStore.getState();
  catalog.resetForRuntimeSwitch(runtimeKey);
  catalog.replaceCatalog(guests, runtimeKey);
  useUIStore.setState({ openGuestPageId: 'dirty-page', isSettingsDialogOpen: true, settingsPage: 'home' });
  const token = Symbol('dirty-mobile');
  setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true });
  const fetchSpy = spyOn(globalThis, 'fetch');
  const expectUntouched = () => {
    expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
    expect(window.location.pathname).toBe('/mobile.html');
    expect(window.location.search).not.toContain('extension=');
  };
  try {
    await act(async () => root.render(<Harness />));
    const before = entries.map(({ href }) => href);

    await act(async () => { expect(navigateFromNotification('/?extension=codex-forecast')).toBe(true); });
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
    await act(async () => cancelGuestPageLeave());
    expectUntouched();
    expect(entries.map(({ href }) => href)).toEqual(before);

    let answer = (_response: Response) => {};
    fetchSpy.mockImplementation(Object.assign(() => new Promise<Response>((resolve) => { answer = resolve; }), { preconnect: () => {} }));
    useGuestsStore.setState({ status: 'loading' });
    await act(async () => { window.history.go(-1); });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    await act(async () => { answer(Response.json({ guests })); });
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
    await act(async () => cancelGuestPageLeave());
    expectUntouched();
    expect(entries.map(({ href }) => href)).toEqual(before);
    expect(cursor).toBe(1);

    await act(async () => { expect(navigateFromNotification('/?extension=paused-ext')).toBe(true); });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expectUntouched();

    await act(async () => { expect(navigateFromNotification('/?extension=codex-forecast')).toBe(true); });
    await act(async () => confirmGuestPageLeave());
    expect(useUIStore.getState().openGuestPageId).toBe('codex-forecast');
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
    expect(window.location.pathname).toBe('/mobile.html');
  } finally {
    fetchSpy.mockRestore();
    clearGuestPageDirty(token);
    cancelGuestPageLeave();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useUIStore.setState({ openGuestPageId: null, isSettingsDialogOpen: false });
  }
});
