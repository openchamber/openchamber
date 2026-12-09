import { beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window();
Object.assign(globalThis, { window: dom, StorageEvent: dom.StorageEvent });

const { useUIStore } = await import('@/stores/useUIStore');
const { followZonePlacementOfOtherWindows, readPersistedZonePlacement } = await import('./zoneSync');
const { flushDeferredStorage } = await import('@/stores/utils/safeStorage');

const saved = (state: { contextSurfaceZones?: Record<string, string>; theme?: string }) => JSON.stringify({ version: 24, state });

beforeEach(() => {
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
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
      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: saved({ contextSurfaceZones: { git: 'left' } }) }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({ git: 'left' });
      expect(useUIStore.getState().contextPanelByDirectory['/repo']?.zones.left.isOpen).toBe(true);

      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: saved({ contextSurfaceZones: {} }) }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({});
    } finally {
      stop();
    }
  });

  test('a rail moved to the bottom in another window moves here too, with the surface on screen', () => {
    useUIStore.getState().openContextSurface('/repo', 'git');
    const stop = followZonePlacementOfOtherWindows();
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: saved({ contextSurfaceZones: { '*': 'bottom', terminal: 'right' } }) }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({ '*': 'bottom', terminal: 'right' });
      expect(useUIStore.getState().contextPanelByDirectory['/repo']?.zones.bottom).toMatchObject({ isOpen: true, activeTabId: 'git' });

      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: saved({ contextSurfaceZones: {} }) }));
      expect(useUIStore.getState().contextSurfaceZones).toEqual({});
      expect(useUIStore.getState().contextPanelByDirectory['/repo']).toMatchObject({ isOpen: true, activeTabId: 'git' });
    } finally {
      stop();
    }
  });

  test('a save from another window with the placement this one has is not answered with a save', () => {
    useUIStore.setState({ contextSurfaceZones: { '*': 'bottom', terminal: 'right' } });
    flushDeferredStorage();
    const otherWindowSave = saved({ contextSurfaceZones: { terminal: 'right', '*': 'bottom' }, theme: 'other window' });
    window.localStorage.setItem('ui-store', otherWindowSave);
    const stop = followZonePlacementOfOtherWindows();
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: 'ui-store', newValue: otherWindowSave }));
      flushDeferredStorage();
      expect(window.localStorage.getItem('ui-store')).toBe(otherWindowSave);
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
});
