import { beforeEach, describe, expect, test } from 'bun:test';
import { forgetLayoutForSafeStart } from '@/lib/desktopSafeStart';
import { closeGuestTabsById } from '@/lib/guests/tabs';
import type { ContextPanelMode } from '@/lib/surfaces/modes';
import { shownContextModes } from '@/lib/workspace/zones';
import { useUIStore } from '@/stores/useUIStore';

const hub = 'plugin:ci-hub';
const originalPersistOptions = useUIStore.persist.getOptions();
const store = () => useUIStore.getState();
const shown = (directory: string) => [...shownContextModes(store().contextPanelByDirectory[directory], store().contextSurfaceZones)];
const enter = (directory: string, available: ContextPanelMode[] = [hub, 'git', 'notes', 'file', 'workflows']) => {
  store().showSharedContextPanels(directory, available);
  return shown(directory);
};

beforeEach(() => {
  useUIStore.setState({
    contextPanelByDirectory: {}, contextSurfaceZones: {}, contextZoneReturnStack: {}, sharedContextPanels: null, sharedPanelsFollowedChat: false, agentWorkflowToolEnabled: true,
  });
});

describe('remembering panels per folder', () => {
  test('knows whether the move to a chat or the user opened the panels on screen', () => {
    const followed = () => store().sharedPanelsFollowedChat;
    store().openContextSurface('/a', 'terminal');
    enter('/b', ['terminal', 'git']);
    expect(followed()).toBe(false);
    store().setPanelsRememberedPerFolder('/a', false);
    enter('/b', ['terminal', 'git']);
    expect(followed()).toBe(true);
    store().closeContextZone('/b', 'right');
    store().openContextSurface('/b', 'terminal');
    expect(followed()).toBe(false);
    enter('/a', ['terminal', 'git']);
    expect(followed()).toBe(true);
    store().setPanelsRememberedPerFolder('/a', true);
    expect(followed()).toBe(false);
  });

  test('is the default: a folder on screen keeps its own panels', () => {
    store().openContextSurface('/a', 'git');
    expect(enter('/b')).toEqual([]);
    expect(enter('/a')).toEqual(['git']);
  });

  test('off: every chat has the panels last opened, and a close counts everywhere', () => {
    store().openContextSurface('/a', hub);
    store().openContextSurface('/b', 'git');
    store().setPanelsRememberedPerFolder('/a', false);
    expect(enter('/b')).toEqual([hub]);
    expect(enter('/new')).toEqual([hub]);

    store().openContextSurface('/new', 'notes');
    expect(enter('/a')).toEqual(['notes']);
    store().closeContextZone('/a', 'right');
    expect(enter('/b')).toEqual([]);
    store().openContextSurface('/b', hub);
    store().closeContextPanelTab('/b', hub);
    expect(enter('/a')).toEqual([]);
  });

  test('back on: each folder reopens what it had, in the zone the panel is in now', () => {
    store().openContextFile('/a', '/a/one.ts');
    store().openContextSurface('/b', 'git');
    store().openContextSurface('/closed', 'git');
    store().closeContextZone('/closed', 'right');
    store().setPanelsRememberedPerFolder('/a', false);
    enter('/b');
    enter('/closed');
    store().openContextSurface('/b', 'notes');
    enter('/a');
    store().moveContextSurfaceToZone('git', 'left');

    store().setPanelsRememberedPerFolder('/a', true);
    expect([shown('/a'), shown('/b'), shown('/closed')]).toEqual([['file'], ['git'], []]);
    expect(store().contextPanelByDirectory['/b'].zones.left.isOpen).toBe(true);
    expect(store().contextPanelByDirectory['/a'].activeTabId).toBe('file:/a/one.ts');
    expect(enter('/a')).toEqual(['file']);
  });

  test('back on after visiting more folders than are kept, a folder still has its tabs', () => {
    store().openContextFile('/a', '/a/one.ts');
    store().setPanelsRememberedPerFolder('/a', false);
    useUIStore.setState({ contextPanelByDirectory: {} });
    for (let index = 0; index < 25; index += 1) enter(`/chat-${index}`);
    expect(store().contextPanelByDirectory['/a']).toBeUndefined();

    store().setPanelsRememberedPerFolder('/chat-24', true);
    store().openContextSurface('/chat-24', 'notes');
    expect(shown('/a')).toEqual(['file']);
    expect(store().contextPanelByDirectory['/a'].tabs.map((tab) => tab.targetPath)).toEqual(['/a/one.ts']);
  });

  test('back on: a file or chat whose tab was replaced or closed meanwhile comes back, beside the newer tabs', () => {
    store().openContextFile('/a', '/a/one.ts', { preview: true });
    store().moveContextSurfaceToZone('chat', 'left');
    store().openContextPanelTab('/a', { mode: 'chat', dedupeKey: 'session:one' });
    store().setPanelsRememberedPerFolder('/a', false);
    store().openContextFile('/a', '/a/two.ts', { preview: true });
    store().closeContextPanelTab('/a', 'chat:session:one');
    expect(store().contextPanelByDirectory['/a'].tabs.map((tab) => tab.targetPath)).toEqual(['/a/two.ts']);

    store().setPanelsRememberedPerFolder('/a', true);
    const panel = store().contextPanelByDirectory['/a'];
    expect([panel.activeTabId, panel.zones.left.activeTabId]).toEqual(['file:/a/one.ts', 'chat:session:one']);
    expect(shown('/a').sort()).toEqual(['chat', 'file']);
    expect(panel.tabs.filter((tab) => tab.preview).map((tab) => tab.targetPath)).toEqual(['/a/two.ts']);
  });

  test('a shared panel already open on another folder or chat shows the folder entered', () => {
    store().openContextPanelTab('/b', { mode: hub, targetDirectory: '/a', targetSessionId: 'other' });
    store().openContextSurface('/a', hub);
    store().setPanelsRememberedPerFolder('/a', false);
    expect(enter('/b')).toEqual([hub]);
    expect(store().contextPanelByDirectory['/b'].tabs).toMatchObject([{ mode: hub, targetDirectory: null, targetSessionId: null }]);
    expect(store().sharedContextPanels?.open).toEqual([hub]);

    store().openTrackerItem('/b', { key: 'linear:ENG-12', url: 'https://linear.app/x/issue/ENG-12', label: 'ENG-12', targetDirectory: '/a' });
    enter('/b', ['pr']);
    expect(store().contextPanelByDirectory['/b'].tabs.find((tab) => tab.targetPath)?.targetDirectory).toBe('/a');
  });

  test('a pinned chat stays where it was opened and the shared panel stays open elsewhere', () => {
    store().openContextSurface('/a', 'git');
    store().setPanelsRememberedPerFolder('/a', false);
    store().openContextPanelTab('/a', { mode: 'chat', dedupeKey: 'session:one' });
    expect(enter('/b')).toEqual(['git']);
    expect(enter('/a')).toEqual(['chat']);
  });

  test('a panel closed for room or unavailable in one folder stays open in the others', () => {
    store().openContextSurface('/a', hub);
    store().setPanelsRememberedPerFolder('/a', false);
    expect(enter('/b', ['git'])).toEqual([]);
    store().closeContextZone('/a', 'right', { onlyHere: true });
    expect(enter('/c')).toEqual([hub]);

    store().showSharedContextPanels('/a', [hub, 'git'], ['git']);
    expect(shown('/a')).toEqual([]);
    store().showSharedContextPanels('/a', [hub, 'git'], [hub]);
    expect(shown('/a')).toEqual([hub]);
  });

  test('a panel moved onto another, or with the rail, is the one a new folder shows', () => {
    store().moveContextSurfaceToZone('git', 'left');
    store().openContextSurface('/a', hub);
    store().openContextSurface('/a', 'git');
    store().setPanelsRememberedPerFolder('/a', false);
    store().moveContextSurfaceToZone(hub, 'left');
    expect(shown('/a')).toEqual([hub]);
    expect(enter('/b')).toEqual([hub]);

    store().moveContextSurfaceToZone('notes', 'bottom');
    store().moveContextSurfaceToZone(hub, 'right');
    store().openContextSurface('/b', 'notes');
    expect(shown('/b').sort()).toEqual(['notes', hub]);
    store().setContextRailDock('bottom');
    expect(shown('/b')).toEqual(['notes']);
    expect(enter('/c')).toEqual(['notes']);
  });

  test('turning Workflows off or losing an extension is not a close by the user', () => {
    store().moveContextSurfaceToZone('workflows', 'left');
    store().openContextSurface('/a', hub);
    store().openContextSurface('/a', 'workflows');
    store().setPanelsRememberedPerFolder('/a', false);
    store().setAgentWorkflowToolEnabled(false);
    closeGuestTabsById('ci-hub');
    expect(enter('/a', ['git'])).toEqual([]);

    store().setAgentWorkflowToolEnabled(true);
    expect(enter('/a').sort()).toEqual([hub, 'workflows']);
  });

  test('safe start closes the panels of this launch only', () => {
    store().openContextSurface('/a', hub);
    store().setPanelsRememberedPerFolder('/a', false);
    forgetLayoutForSafeStart();
    expect(shown('/a')).toEqual([]);
    expect(enter('/a')).toEqual([hub]);
    expect(enter('/never-opened')).toEqual([hub]);
  });

  test('survives a restart, and unreadable saved data falls back to the default', async () => {
    store().openContextSurface('/a', 'git');
    store().setPanelsRememberedPerFolder('/a', false);
    const saved = JSON.parse(JSON.stringify(store().sharedContextPanels));
    const load = async <T,>(value: T) => {
      const state = { ...store(), sharedContextPanels: value };
      useUIStore.persist.setOptions({ storage: { getItem: () => ({ state, version: 1 }), setItem: () => undefined, removeItem: () => undefined } });
      await useUIStore.persist.rehydrate();
      return store().sharedContextPanels;
    };
    try {
      expect(await load({ ...saved, open: ['git', 'chat', 'nonsense', 4] })).toEqual(saved);
      expect(await load('broken')).toBeNull();
      expect(await load(undefined)).toBeNull();
    } finally {
      useUIStore.persist.setOptions(originalPersistOptions);
    }
  });
});
