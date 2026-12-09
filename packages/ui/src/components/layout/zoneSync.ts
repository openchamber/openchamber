import { z } from 'zod';
import { shallow } from 'zustand/shallow';
import { isContextPanelMode } from '@/lib/surfaces/modes';
import { railDockOf, zonePlacementSchema, zoneOfMode, type ContextZonePlacement } from '@/lib/workspace/zones';
import { useUIStore } from '@/stores/useUIStore';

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

export const followZonePlacementOfOtherWindows = (): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== UI_STORE_KEY) return;
    const incoming = readPersistedZonePlacement(event.newValue);
    if (!incoming || shallow(incoming, useUIStore.getState().contextSurfaceZones)) return;
    useUIStore.getState().setContextRailDock(railDockOf(incoming));
    const current = useUIStore.getState().contextSurfaceZones;
    const modes = new Set([...Object.keys(current), ...Object.keys(incoming)].filter(isContextPanelMode));
    for (const mode of modes) {
      const zone = zoneOfMode(incoming, mode);
      if (zone !== zoneOfMode(useUIStore.getState().contextSurfaceZones, mode)) {
        useUIStore.getState().moveContextSurfaceToZone(mode, zone);
      }
    }
    useUIStore.setState({ contextSurfaceZones: incoming });
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
};
