import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { detachContextPanel, startContextWindowOwner } from '@/lib/contextWindow/owner';
import { openGuestSurface } from '@/lib/guests/open-surface';
import { useGuestsStore } from '@/lib/guests/store';
import { closeGuestTabsById } from '@/lib/guests/tabs';
import type { InstalledGuest } from '@/lib/guests/types';
import { getZoneView, resolveZoneActiveTab, type ContextZone } from '@/lib/workspace/zones';
import { useUIStore } from '@/stores/useUIStore';

const one = 'plugin:sidebar-one';
const two = 'plugin:sidebar-two';
const fixture = (id: string): InstalledGuest => ({
  id, name: id, icon: 'window', entry: 'panel.html', source: 'path', capabilities: { requested: [], granted: [] },
});
const originalUI = useUIStore.getState();
const originalGuests = useGuestsStore.getState();
const state = useUIStore.getState;
const move = (directory: string, tabId: string, to: ContextZone | 'sidebar') => state().moveExtensionPanel({ directory, tabId, to });
const shown = (directory: string, zone: ContextZone) => {
  const panel = state().contextPanelByDirectory[directory];
  return panel && getZoneView(panel, zone).isOpen ? resolveZoneActiveTab(panel, state().contextSurfaceZones, zone) : null;
};

beforeEach(() => {
  useGuestsStore.setState({ status: 'ready', guests: [fixture('sidebar-one'), fixture('sidebar-two')] });
  useUIStore.setState({
    contextPanelByDirectory: {}, contextSurfaceZones: {}, sidebarExtension: null, isSidebarOpen: false,
    contextZoneReturnStack: {}, sharedContextPanels: null,
  });
});

afterEach(() => {
  useUIStore.setState(originalUI, true);
  useGuestsStore.setState(originalGuests, true);
});

describe('moving an extension panel to the sidebar', () => {
  for (const zone of ['left', 'bottom', 'right'] as const) {
    test(`returns the exact tab and its target to the ${zone} zone`, () => {
      state().openContextPanelTab('/repo', { mode: one, targetDirectory: '/worktree', targetSessionId: 'session' });
      expect(move('/repo', one, 'sidebar')).toBe(true);
      expect(state().isSidebarOpen).toBe(true);
      expect(state().contextPanelByDirectory['/repo'].tabs).toEqual([]);
      expect(move('/repo', one, zone)).toBe(true);
      expect(shown('/repo', zone)).toMatchObject({ id: one, targetDirectory: '/worktree', targetSessionId: 'session' });
      expect(state().sidebarExtension).toBeNull();
    });
  }

  test('replaces the occupant in one update and leaves the next native panel in front', () => {
    state().openContextPanelTab('/repo', { mode: 'notes' });
    state().openContextPanelTab('/repo', { mode: one, targetSessionId: 'session' });
    expect(move('/repo', one, 'sidebar')).toBe(true);
    state().openContextPanelTab('/repo', { mode: two });
    const occupants: Array<string | undefined> = [];
    const unsubscribe = useUIStore.subscribe((next) => occupants.push(next.sidebarExtension?.tab.id));
    try {
      expect(move('/repo', 'plugin:unavailable', 'sidebar')).toBe(false);
      expect(state().sidebarExtension?.tab.id).toBe(one);
      expect(move('/repo', two, 'sidebar')).toBe(true);
      expect(occupants).toEqual([two]);
      expect(shown('/repo', 'right')?.id).toBe('notes');
      expect(state().contextPanelByDirectory['/repo'].tabs.find((tab) => tab.id === one))
        .toMatchObject({ targetSessionId: 'session' });
    } finally {
      unsubscribe();
    }
  });

  test('moves an inactive extension tab without moving the active neighbor', () => {
    state().openContextPanelTab('/repo', { mode: one });
    state().openContextPanelTab('/repo', { mode: 'notes' });
    expect(move('/repo', 'notes', 'sidebar')).toBe(false);
    expect(move('/repo', one, 'sidebar')).toBe(true);
    expect(shown('/repo', 'right')?.id).toBe('notes');
  });

  test('reloads the tab in its native zone with its target and keeps the foreground panel', () => {
    state().openContextPanelTab('/repo', { mode: 'notes' });
    state().openContextPanelTab('/repo', { mode: one, targetDirectory: '/worktree', targetSessionId: 'pinned' });
    expect(move('/repo', one, 'sidebar')).toBe(true);
    const options = useUIStore.persist.getOptions();
    const snapshot = options.partialize?.(state());
    expect(snapshot).not.toHaveProperty('sidebarExtension');
    const reloaded = options.merge?.(JSON.parse(JSON.stringify(snapshot)), useUIStore.getInitialState());
    expect(reloaded?.sidebarExtension).toBeNull();
    expect(reloaded?.contextPanelByDirectory['/repo'].tabs.find((tab) => tab.id === one))
      .toMatchObject({ targetDirectory: '/worktree', targetSessionId: 'pinned' });
    expect(reloaded?.contextPanelByDirectory['/repo'].activeTabId).toBe('notes');
  });

  for (const moveFirst of [true, false]) {
    test(`shares the same extension with another chat when moving ${moveFirst ? 'before' : 'after'} enabling sharing`, () => {
      state().openContextPanelTab('/repo', { mode: 'notes' });
      state().openContextPanelTab('/repo', { mode: one, targetSessionId: 'pinned' });
      if (moveFirst) expect(move('/repo', one, 'sidebar')).toBe(true);
      state().setPanelsRememberedPerFolder('/repo', false);
      if (!moveFirst) expect(move('/repo', one, 'sidebar')).toBe(true);

      state().showSharedContextPanels('/other', [one]);
      expect(shown('/other', 'right')?.id).toBe(one);
      state().showSharedContextPanels('/repo', [one, 'notes']);
      state().setPanelsRememberedPerFolder('/repo', true);
      expect(state().sidebarExtension?.tab).toMatchObject({ id: one, targetSessionId: 'pinned' });
      expect(shown('/repo', 'right')?.id).toBe('notes');
      expect(state().contextPanelByDirectory['/repo'].tabs.some((tab) => tab.id === one)).toBe(false);
    });
  }

  test('clears the previous target on an untargeted open in both locations', () => {
    state().openContextPanelTab('/repo', { mode: one, targetDirectory: '/worktree', targetSessionId: 'pinned' });
    expect(openGuestSurface({ mode: one, directory: '/repo', supported: true })).toEqual({ ok: true });
    expect(shown('/repo', 'right')).toMatchObject({ targetDirectory: null, targetSessionId: null });

    state().openContextPanelTab('/repo', { mode: one, targetDirectory: '/worktree', targetSessionId: 'pinned' });
    expect(move('/repo', one, 'sidebar')).toBe(true);
    state().setSidebarOpen(false);
    expect(openGuestSurface({ mode: one, directory: '/repo', supported: true })).toEqual({ ok: true });
    expect(state().sidebarExtension?.tab).toMatchObject({ targetDirectory: null, targetSessionId: null });
    expect(state().contextPanelByDirectory['/repo'].tabs).toEqual([]);
  });

  test('reopens the same sidebar tab from the rail and from a guest request', () => {
    const id = `${one}:custom`;
    state().openContextPanelTab('/repo', {
      mode: one, dedupeKey: 'custom', targetDirectory: '/worktree', targetSessionId: 'old-session',
    });
    expect(move('/repo', id, 'sidebar')).toBe(true);
    state().setSidebarOpen(false);
    state().openContextSurface('/repo', one);
    expect(state().isSidebarOpen).toBe(true);
    expect(state().sidebarExtension?.tab).toMatchObject({ id, targetDirectory: null, targetSessionId: null });

    expect(openGuestSurface({ mode: one, directory: '/repo', supported: true, targetSessionId: 'new-session' })).toEqual({ ok: true });
    expect(state().sidebarExtension?.tab).toMatchObject({ id, targetSessionId: 'new-session' });
    expect(openGuestSurface({ mode: one, directory: '/repo', supported: true })).toEqual({ ok: true });
    expect(state().sidebarExtension?.tab).toMatchObject({ id, targetSessionId: null });
    expect(state().contextPanelByDirectory['/repo'].tabs).toEqual([]);
  });

  test('closing the sidebar tab by its directory and id also stops it from following other chats', () => {
    state().openContextPanelTab('/repo', { mode: one });
    state().setPanelsRememberedPerFolder('/repo', false);
    expect(move('/repo', one, 'sidebar')).toBe(true);
    state().closeContextPanelTab('/unrelated', one);
    expect(state().sidebarExtension?.tab.id).toBe(one);
    state().closeContextPanelTab('/repo', one);
    expect(state().sidebarExtension).toBeNull();
    state().showSharedContextPanels('/other', [one]);
    expect(shown('/other', 'right')).toBeNull();
  });

  test('retargeting a sidebar tab keeps its existing path and fallback title', () => {
    state().openContextPanelTab('/repo', { mode: one, targetPath: '/fixture', sessionTitleFallback: 'Fixture title' });
    expect(move('/repo', one, 'sidebar')).toBe(true);
    state().openContextPanelTab('/repo', { mode: one, targetSessionId: 'new-session' });
    expect(state().sidebarExtension?.tab).toMatchObject({
      targetPath: '/fixture', sessionTitleFallback: 'Fixture title', targetSessionId: 'new-session',
    });
  });

  test('leaves the sidebar panel in place when the browser blocks detaching', async () => {
    const browser = new Window({ url: 'http://localhost/' });
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
    browser.open = () => null;
    const stop = startContextWindowOwner();
    try {
      state().openContextPanelTab('/repo', { mode: one, targetSessionId: 'pinned' });
      expect(move('/repo', one, 'sidebar')).toBe(true);
      const slot = state().sidebarExtension;
      expect(await detachContextPanel()).toBe('blocked');
      expect(state().sidebarExtension).toBe(slot);
      expect(state().contextPanelByDirectory['/repo'].tabs).toEqual([]);
    } finally {
      stop();
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      await browser.happyDOM.close();
    }
  });

  test('launcher, guest requests, and shared panel restoration reuse the slot', () => {
    state().openContextPanelTab('/repo', { mode: one });
    state().setPanelsRememberedPerFolder('/repo', false);
    expect(move('/repo', one, 'sidebar')).toBe(true);
    state().showSharedContextPanels('/repo', [one]);
    state().setPanelsRememberedPerFolder('/repo', true);
    state().setSidebarOpen(false);
    state().openContextSurface('/repo', one);
    expect(state().isSidebarOpen).toBe(true);
    expect(openGuestSurface({ mode: one, directory: '/repo', supported: true, targetSessionId: 'new-session' })).toEqual({ ok: true });
    expect(state().sidebarExtension?.tab.targetSessionId).toBe('new-session');
    expect(state().contextPanelByDirectory['/repo'].tabs).toEqual([]);
    closeGuestTabsById('sidebar-one');
    expect(state().sidebarExtension).toBeNull();
  });
});
