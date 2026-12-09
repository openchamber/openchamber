import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window();
Object.assign(globalThis, { window: dom, StorageEvent: dom.StorageEvent });

const { useUIStore } = await import('@/stores/useUIStore');
const { flushDeferredStorage, getSafeStorage } = await import('@/stores/utils/safeStorage');
const { followZonePlacementOfOtherWindows, readPersistedZonePlacement } = await import('./zoneSync');

const saved = (state: { contextSurfaceZones?: Record<string, string>; theme?: string }) => JSON.stringify({ version: 24, state });

// Another window's save lands in the shared localStorage before its event arrives.
const savedByAnotherWindow = (value: string) => {
  getSafeStorage().setItem('ui-store', value);
  window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: value }));
};

beforeEach(() => {
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
  flushDeferredStorage();
});

describe('zone placement across windows', () => {
  test('reads only a placement that is there and well formed', () => {
    expect(readPersistedZonePlacement(saved({ contextSurfaceZones: { terminal: 'bottom', git: 'nowhere' } })))
      .toEqual({ terminal: 'bottom' });
    expect(readPersistedZonePlacement(saved({ theme: 'dark' }))).toBeNull();
    expect(readPersistedZonePlacement('{not json')).toBeNull();
    expect(readPersistedZonePlacement(null)).toBeNull();
  });

  test('a move saved by another window is adopted, and the surface on screen goes along', () => {
    useUIStore.getState().openContextSurface('/repo', 'git');
    const stop = followZonePlacementOfOtherWindows();
    try {
      savedByAnotherWindow(saved({ contextSurfaceZones: { git: 'left' } }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({ git: 'left' });
      expect(useUIStore.getState().contextPanelByDirectory['/repo']?.zones.left.isOpen).toBe(true);
      // The save this window still had waiting goes out with the adopted placement, not its stale one.
      flushDeferredStorage();
      expect(readPersistedZonePlacement(getSafeStorage().getItem('ui-store'))).toEqual({ git: 'left' });

      savedByAnotherWindow(saved({ contextSurfaceZones: {} }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({});
    } finally {
      stop();
    }
  });

  test('a rail moved to the bottom in another window moves here too, with the surface on screen', () => {
    useUIStore.getState().openContextSurface('/repo', 'git');
    const stop = followZonePlacementOfOtherWindows();
    try {
      savedByAnotherWindow(saved({ contextSurfaceZones: { '*': 'bottom', terminal: 'right' } }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({ '*': 'bottom', terminal: 'right' });
      expect(useUIStore.getState().contextPanelByDirectory['/repo']?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });

      savedByAnotherWindow(saved({ contextSurfaceZones: {} }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({});
      expect(useUIStore.getState().contextPanelByDirectory['/repo']).toMatchObject({ isOpen: true, activeTabId: 'git' });
    } finally {
      stop();
    }
  });

  test('other keys and unreadable values leave the placement alone', () => {
    useUIStore.setState({ contextSurfaceZones: { terminal: 'bottom' } });
    const stop = followZonePlacementOfOtherWindows();
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: saved({ contextSurfaceZones: {} }) }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: 'garbage' }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({ terminal: 'bottom' });
    } finally {
      stop();
    }
  });

  test('unrelated ui-store writes with unchanged placement do not re-trigger state updates or storage writes', () => {
    useUIStore.setState({ contextSurfaceZones: { terminal: 'bottom' } });
    flushDeferredStorage();
    savedByAnotherWindow(saved({ contextSurfaceZones: { terminal: 'bottom' }, theme: 'light' }));

    let notifications = 0;
    const unsubscribe = useUIStore.subscribe(() => {
      notifications += 1;
    });
    const setItemSpy = spyOn(getSafeStorage(), 'setItem');

    const stop = followZonePlacementOfOtherWindows();
    try {
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'ui-store',
        newValue: saved({ contextSurfaceZones: { terminal: 'bottom' }, theme: 'light' }),
      }));
      flushDeferredStorage();
      const uiStoreWrites = setItemSpy.mock.calls.filter(([key]) => key === 'ui-store').length;
      expect(notifications).toBe(0);
      expect(uiStoreWrites).toBe(0);
    } finally {
      stop();
      unsubscribe();
      setItemSpy.mockRestore();
    }
  });

  test('two windows that saved conflicting moves settle on the latest save without writing back', async () => {
    // A second store module is a second window: its own state and pending saves, the same localStorage.
    // SAFETY: the query only makes Bun load a fresh copy of the same module, so it has the same exports.
    const windowB = await import(`@/stores/useUIStore?window=b-${Date.now()}`) as typeof import('@/stores/useUIStore');
    const storeA = useUIStore;
    const storeB = windowB.useUIStore;
    const listenersOf = (listeners: Set<(event: StorageEvent) => void>) => ({
      addEventListener: (_type: 'storage', listener: (event: StorageEvent) => void) => { listeners.add(listener); },
      removeEventListener: (_type: 'storage', listener: (event: StorageEvent) => void) => { listeners.delete(listener); },
    });
    const listenersA = new Set<(event: StorageEvent) => void>();
    const listenersB = new Set<(event: StorageEvent) => void>();
    const deliver = (listeners: Set<(event: StorageEvent) => void>, newValue: string) => {
      const event = new StorageEvent('storage', { key: 'ui-store', newValue });
      for (const listener of listeners) listener(event);
    };

    for (const store of [storeA, storeB]) {
      store.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
      store.getState().openContextSurface('/repo', 'git');
    }
    storeB.getState().openContextSurface('/repo', 'terminal');
    flushDeferredStorage();

    const setItemSpy = spyOn(getSafeStorage(), 'setItem');
    const stopA = followZonePlacementOfOtherWindows(storeA, listenersOf(listenersA));
    const stopB = followZonePlacementOfOtherWindows(storeB, listenersOf(listenersB));
    try {
      storeA.getState().moveContextSurfaceToZone('git', 'left');
      storeB.getState().moveContextSurfaceToZone('git', 'bottom');
      flushDeferredStorage();
      const initialSaves = setItemSpy.mock.calls.filter(([key]) => key === 'ui-store').map(([, value]) => value);
      expect(initialSaves).toHaveLength(2);
      const saveOf = (zone: string) => initialSaves.find((value) => readPersistedZonePlacement(value)?.git === zone) ?? '';
      const latest = readPersistedZonePlacement(getSafeStorage().getItem('ui-store'));
      expect(latest).toEqual({ git: 'bottom' });

      deliver(listenersB, saveOf('left'));
      deliver(listenersA, saveOf('bottom'));
      flushDeferredStorage();

      expect(storeA.getState().contextSurfaceZones).toEqual({ git: 'bottom' });
      expect(storeB.getState().contextSurfaceZones).toEqual({ git: 'bottom' });
      expect(setItemSpy.mock.calls.filter(([key]) => key === 'ui-store')).toHaveLength(2);

      // Each window keeps its own tabs, and the surface it shows goes along to the adopted zone.
      expect(storeA.getState().contextPanelByDirectory['/repo']?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });
      expect(storeA.getState().contextPanelByDirectory['/repo']?.tabs.map((tab) => tab.mode)).toEqual(['git']);
      expect(storeB.getState().contextPanelByDirectory['/repo']?.tabs.map((tab) => tab.mode).sort()).toEqual(['git', 'terminal']);
    } finally {
      stopA();
      stopB();
      setItemSpy.mockRestore();
    }
  });
});
