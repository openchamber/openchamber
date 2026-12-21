import { z } from 'zod';
import { isContextPanelMode } from '@/lib/surfaces/modes';
import { railDockOf, zonePlacementSchema, zoneOfMode, type ContextZonePlacement } from '@/lib/workspace/zones';
import { adoptWithoutSaving } from '@/stores/ui/persistence';
import { useUIStore } from '@/stores/useUIStore';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const UI_STORE_KEY = 'ui-store';

const persistedPlacementSchema = z.object({
  state: z.object({ contextSurfaceZones: z.record(z.string(), z.unknown()) }),
});

export const readPersistedZonePlacement = (raw: string | null): ContextZonePlacement | null => {
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = persistedPlacementSchema.safeParse(json);
  return parsed.success ? zonePlacementSchema.parse(parsed.data.state.contextSurfaceZones) : null;
};

const sameZonePlacement = (a: ContextZonePlacement, b: ContextZonePlacement): boolean => {
  const entriesA = Object.entries(a);
  if (entriesA.length !== Object.keys(b).length) return false;
  const entriesB = new Map(Object.entries(b));
  return entriesA.every(([key, value]) => entriesB.get(key) === value);
};

type UIStoreApi = typeof useUIStore;
type StorageEventTarget = {
  addEventListener(type: 'storage', listener: (event: StorageEvent) => void): void;
  removeEventListener(type: 'storage', listener: (event: StorageEvent) => void): void;
};

export const followZonePlacementOfOtherWindows = (
  store: UIStoreApi = useUIStore,
  target: StorageEventTarget = window,
): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== UI_STORE_KEY || !readPersistedZonePlacement(event.newValue)) return;
    const incoming = readPersistedZonePlacement(getSafeStorage().getItem(UI_STORE_KEY));
    if (!incoming) return;
    const current = store.getState().contextSurfaceZones;
    if (sameZonePlacement(current, incoming)) return;
    adoptWithoutSaving(() => {
      if (railDockOf(incoming) !== railDockOf(current)) {
        store.getState().setContextRailDock(railDockOf(incoming));
      }
      const modes = new Set([...Object.keys(current), ...Object.keys(incoming)].filter(isContextPanelMode));
      for (const mode of modes) {
        const zone = zoneOfMode(incoming, mode);
        if (zone !== zoneOfMode(store.getState().contextSurfaceZones, mode)) {
          store.getState().moveContextSurfaceToZone(mode, zone);
        }
      }
      if (!sameZonePlacement(store.getState().contextSurfaceZones, incoming)) {
        store.setState({ contextSurfaceZones: incoming });
      }
    });
  };
  target.addEventListener('storage', onStorage);
  return () => target.removeEventListener('storage', onStorage);
};
