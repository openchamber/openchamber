import { create } from 'zustand';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { subscribeToConfigChanges } from '@/lib/configSync';
import { subscribeToSettingsSynced } from '@/lib/settingsSynced';


export type SmallModelAvailability = 'unknown' | 'available' | 'unavailable';

const MAX_AGE_MS = 60_000;

export interface SessionModelRef {
  providerID: string;
  modelID: string;
}

const toKey = (directory: string | null | undefined, model?: SessionModelRef | null): string =>
  `${getRuntimeKey()}::${directory?.trim() || '__global__'}${model ? `::${model.providerID}/${model.modelID}` : ''}`;

const inFlight = new Map<string, Promise<void>>();

interface SmallModelStore {
  byKey: Record<string, { availability: SmallModelAvailability; titles: SmallModelAvailability; fetchedAt: number }>;
  ensureFresh: (directory?: string | null, model?: SessionModelRef | null) => Promise<void>;
  invalidate: () => void;
}

export const useSmallModelStore = create<SmallModelStore>()((set, get) => ({
  byKey: {},

  ensureFresh: async (directory, model) => {
    const key = toKey(directory, model);
    const entry = get().byKey[key];
    if (entry && Date.now() - entry.fetchedAt < MAX_AGE_MS) return;
    const pending = inFlight.get(key);
    if (pending) return pending;

    const request = (async () => {
      try {
        const trimmed = directory?.trim() ?? '';
        const query = new URLSearchParams({ ...(trimmed && { directory: trimmed }), ...model }).toString();
        const response = await runtimeFetch(`/api/small-model${query && `?${query}`}`);
        if (!response.ok) return;
        // SAFETY: `GET /api/small-model` (server `small-model/routes.js`)
        // answers `{ available: boolean, titlesAvailable: boolean, ... }`;
        // anything but a real boolean is treated as "no answer" below, and a
        // server without `titlesAvailable` names sessions with the small model.
        const payload = (await response.json().catch(() => null)) as { available?: boolean; titlesAvailable?: boolean } | null;
        const available = payload?.available;
        if (available !== true && available !== false) return;
        const titles = payload?.titlesAvailable ?? available;
        set((state) => ({
          byKey: {
            ...state.byKey,
            [key]: { availability: available ? 'available' : 'unavailable', titles: titles ? 'available' : 'unavailable', fetchedAt: Date.now() },
          },
        }));
      } catch {
        // Transport failure: keep whatever we knew.
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, request);
    return request;
  },

  invalidate: () => {
    inFlight.clear();
    set({ byKey: {} });
  },
}));

export const selectSmallModelAvailability = (
  state: SmallModelStore,
  directory: string | null | undefined,
  model?: SessionModelRef | null,
): SmallModelAvailability => state.byKey[toKey(directory, model)]?.availability ?? 'unknown';

export const selectTitleModelAvailability = (
  state: SmallModelStore,
  directory: string | null | undefined,
  model?: SessionModelRef | null,
): SmallModelAvailability => state.byKey[toKey(directory, model)]?.titles ?? 'unknown';

subscribeToConfigChanges(() => useSmallModelStore.getState().invalidate());
subscribeRuntimeEndpointChanged(() => useSmallModelStore.getState().invalidate());
subscribeToSettingsSynced(() => useSmallModelStore.getState().invalidate());
