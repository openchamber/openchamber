import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { useUIStore } from '@/stores/useUIStore';
import { getZoneView } from '@/lib/workspace/zones';
import { isZoneDisplaced, watchZoneFit, type SidebarFoldReason } from './zoneFitWatch';

const directory = '/repo';
let rowWidth = 1600;
let stops: Array<() => void> = [];

const watch = (folded: { current: SidebarFoldReason | null } = { current: null }) => {
  stops.push(watchZoneFit({ directoryKey: directory, folded, readRowWidth: () => rowWidth }));
  return folded;
};
const store = () => useUIStore.getState();
const sidebar = () => ({ open: store().isSidebarOpen, foldedForExpanded: store().sidebarFoldedForExpandedZone });
const toggleExpanded = (zone: 'left' | 'right' = 'right') => store().toggleContextPanelExpanded(directory, zone);

beforeEach(() => {
  rowWidth = 1600;
  useUIStore.setState({
    contextPanelByDirectory: {},
    expandedContextZone: null,
    contextSurfaceZones: {},
    isSidebarOpen: true,
    sidebarFoldedForExpandedZone: false,
    sidebarFoldedForSide: null,
    sidebarWidth: 280,
  });
  store().openContextPanelTab(directory, { mode: 'git' });
});

afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
});

describe('watchZoneFit with an expanded zone', () => {
  test('expanding folds the sidebar and collapsing brings it back', () => {
    watch();
    toggleExpanded();
    expect(sidebar()).toEqual({ open: false, foldedForExpanded: true });
    toggleExpanded();
    expect(sidebar()).toEqual({ open: true, foldedForExpanded: false });
  });

  test('a sidebar the user toggled in between stays as they left it', () => {
    watch();
    toggleExpanded();
    store().setSidebarOpen(true);
    store().setSidebarOpen(false);
    expect(sidebar()).toEqual({ open: false, foldedForExpanded: false });
    toggleExpanded();
    expect(sidebar().open).toBe(false);
  });

  test('closing the expanded zone brings the sidebar back too', () => {
    watch();
    toggleExpanded();
    store().closeContextZone(directory, 'right');
    expect(sidebar()).toEqual({ open: true, foldedForExpanded: false });
  });

  test('a directory without a panel keeps the chat alone without cancelling window expansion', () => {
    store().openContextSurface('/other', 'browser');
    store().openContextSurface('/closed', 'terminal');
    store().closeContextZone('/closed', 'right');
    const folded = { current: null };
    const visit = (directoryKey: string) => {
      stops.pop()?.();
      stops.push(watchZoneFit({ directoryKey, folded, readRowWidth: () => rowWidth }));
    };
    visit(directory);
    toggleExpanded();
    const panels = store().contextPanelByDirectory;
    visit('/fresh');
    expect(sidebar().open).toBe(true);
    expect(store().contextPanelByDirectory['/fresh']).toBeUndefined();
    visit('/closed');
    expect(store().contextPanelByDirectory['/closed'].isOpen).toBe(false);
    expect(sidebar().open).toBe(true);
    visit('/other');
    expect(sidebar().open).toBe(false);
    expect(store().contextPanelByDirectory['/other'].tabs[0].mode).toBe('browser');
    store().toggleContextPanelExpanded('/other');
    visit(directory);
    expect(sidebar().open).toBe(true);
    expect(store().expandedContextZone).toBeNull();
    expect(store().contextPanelByDirectory).toBe(panels);
  });

  test('remounting the watcher keeps the fold until collapse', () => {
    watch();
    toggleExpanded();
    for (const stop of stops) stop();
    stops = [];

    watch();
    expect(sidebar()).toEqual({ open: false, foldedForExpanded: true });
    toggleExpanded();
    expect(sidebar()).toEqual({ open: true, foldedForExpanded: false });
  });

  test('a side zone that needs the sidebar room keeps it folded after the collapse', () => {
    store().moveContextSurfaceToZone('terminal', 'left');
    watch();
    toggleExpanded();
    // Folded, the row has the sidebar's room: 1600 px now, 1320 once it is back.
    store().openContextPanelTab(directory, { mode: 'terminal' });
    toggleExpanded();
    expect(sidebar()).toEqual({ open: false, foldedForExpanded: false });
  });

  test('a side zone that fits beside the returning sidebar lets it come back', () => {
    rowWidth = 1900;
    store().moveContextSurfaceToZone('terminal', 'left');
    watch();
    toggleExpanded();
    store().openContextPanelTab(directory, { mode: 'terminal' });
    toggleExpanded();
    expect(sidebar()).toEqual({ open: true, foldedForExpanded: false });
  });
});

describe('watchZoneFit after a reload', () => {
  const reload = async () => {
    for (const stop of stops) stop();
    stops = [];
    const options = useUIStore.persist.getOptions();
    const saved = JSON.parse(JSON.stringify(options.partialize?.(store())));
    useUIStore.persist.setOptions({ storage: {
      getItem: () => ({ version: options.version, state: saved }),
      setItem: () => undefined,
      removeItem: () => undefined,
    } });
    try {
      useUIStore.setState(useUIStore.getInitialState(), true);
      await useUIStore.persist.rehydrate();
    } finally {
      useUIStore.persist.setOptions(options);
    }
  };
  const foldForRightPanel = () => {
    rowWidth = 800;
    store().closeContextZone(directory, 'right');
    watch();
    store().openContextPanelTab(directory, { mode: 'git' });
    expect(sidebar().open).toBe(false);
  };

  test('closing the panel the sidebar folded for brings the sidebar back', async () => {
    foldForRightPanel();
    await reload();
    expect(sidebar().open).toBe(false);
    watch();
    expect(sidebar().open).toBe(false);
    store().closeContextZone(directory, 'right');
    expect(sidebar().open).toBe(true);
  });

  test('a sidebar the user closed stays closed', async () => {
    foldForRightPanel();
    store().setSidebarOpen(true);
    store().setSidebarOpen(false);
    await reload();
    watch();
    store().closeContextZone(directory, 'right');
    expect(sidebar().open).toBe(false);
  });
});

describe('watchZoneFit displacing the other side', () => {
  test('a side closed to make room counts as displaced until it comes back', () => {
    rowWidth = 600;
    store().moveContextSurfaceToZone('terminal', 'left');
    watch();
    store().openContextPanelTab(directory, { mode: 'terminal' });
    expect(getZoneView(store().contextPanelByDirectory[directory], 'right').isOpen).toBe(false);
    expect(isZoneDisplaced(directory, 'right')).toBe(true);
    store().closeContextZone(directory, 'left');
    expect(getZoneView(store().contextPanelByDirectory[directory], 'right').isOpen).toBe(true);
    expect(isZoneDisplaced(directory, 'right')).toBe(false);
  });

  test('a side the user closes is not displaced', () => {
    watch();
    store().closeContextZone(directory, 'right');
    expect(isZoneDisplaced(directory, 'right')).toBe(false);
  });

  test('shared panels arriving on both sides of a narrow window leave one open, here only', () => {
    rowWidth = 600;
    store().moveContextSurfaceToZone('terminal', 'left');
    store().openContextPanelTab('/wide', { mode: 'git' });
    store().openContextPanelTab('/wide', { mode: 'terminal' });
    useUIStore.setState({ sharedContextPanels: null });
    store().setPanelsRememberedPerFolder('/wide', false);
    store().closeContextZone(directory, 'right', { onlyHere: true });
    watch();
    store().showSharedContextPanels(directory, ['git', 'terminal']);
    const panel = store().contextPanelByDirectory[directory];
    expect([getZoneView(panel, 'left').isOpen, getZoneView(panel, 'right').isOpen]).toEqual([false, true]);
    expect([...store().sharedContextPanels?.open ?? []].sort()).toEqual(['git', 'terminal']);
    store().setPanelsRememberedPerFolder('/wide', true);
  });
});
