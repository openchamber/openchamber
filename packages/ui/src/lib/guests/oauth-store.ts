import { create } from 'zustand';
import { getRuntimeKey } from '@/lib/runtime-switch';

import { loadGuestOauthStatus, saveExtensionSetting, type GuestOauthStatus } from './oauth.ts';

type GuestOauthState = {
  byId: Record<string, GuestOauthStatus>;
  setStatus: (guestId: string, status: GuestOauthStatus) => void;
  refresh: (guestId: string) => Promise<GuestOauthStatus | null>;
  saveSetting: (guestId: string, id: string, value: string, secret: boolean) => Promise<boolean>;
  resetForRuntimeSwitch: () => void;
};

let generation = 0;
const writes = new Map<string, Promise<boolean>>();
let leaveRuntime = () => {};
const untilRuntimeSwitch = () => new Promise<void>((resolve) => { leaveRuntime = resolve; });
let runtimeLeft = untilRuntimeSwitch();

export const useGuestOauthStore = create<GuestOauthState>((set, get) => ({
  byId: {},
  setStatus: (guestId, status) => {
    set((state) => ({ byId: { ...state.byId, [guestId]: status } }));
  },
  refresh: async (guestId) => {
    const requestGeneration = generation;
    const runtimeKey = getRuntimeKey();
    const before = get().byId[guestId];
    const status = await loadGuestOauthStatus(guestId);
    if (requestGeneration !== generation || getRuntimeKey() !== runtimeKey) return null;
    if (get().byId[guestId] !== before) return get().byId[guestId] ?? null;
    if (status) {
      set((state) => ({ byId: { ...state.byId, [guestId]: status } }));
    }
    return status;
  },
  saveSetting: async (guestId, id, value, secret) => {
    const owner = generation;
    const runtime = getRuntimeKey();
    const current = () => owner === generation && runtime === getRuntimeKey();
    const write = Promise.race([writes.get(guestId), runtimeLeft]).then(async () => {
      if (!current()) return false;
      const status = await saveExtensionSetting(guestId, id, value, secret);
      if (!status) return false;
      if (current()) {
        const known = get().byId[guestId];
        get().setStatus(guestId, known ? { ...known, settings: status.settings, secretsSet: status.secretsSet } : status);
      }
      return true;
    });
    writes.set(guestId, write);
    try {
      return await write;
    } finally {
      if (writes.get(guestId) === write) writes.delete(guestId);
    }
  },
  resetForRuntimeSwitch: () => {
    generation++;
    writes.clear();
    leaveRuntime();
    runtimeLeft = untilRuntimeSwitch();
    set({ byId: {} });
  },
}));
