import { getRuntimeKey } from '@/lib/runtime-switch';

import { isGuestActive } from './capabilities';
import { useGuestsStore } from './store';
import type { InstalledGuest } from './types';

const authorizationSignature = (guest: InstalledGuest | null): string => JSON.stringify({
  storageId: guest?.storageId,
  version: guest?.version,
  entry: guest?.entry,
  statusEntry: guest?.statusEntry,
  pageEntry: guest?.pageEntry,
  attachEntry: guest?.attachEntry,
  origins: guest?.origins ?? [],
  grants: guest?.capabilities.granted ?? [],
  service: guest?.service?.granted ?? false,
});

export const guestFrameAuthorization = (installation: InstalledGuest | null, guestId: string, runtimeKey: string) => {
  const expected = authorizationSignature(installation);
  const currentGuest = () => useGuestsStore.getState().guests.find((entry) => entry.id === guestId) ?? null;
  const authorized = () => {
    const catalog = useGuestsStore.getState();
    const current = currentGuest();
    return getRuntimeKey() === runtimeKey && catalog.runtimeKey === runtimeKey && catalog.status === 'ready'
      && Boolean(current && installation && isGuestActive(current) && authorizationSignature(current) === expected);
  };
  return { currentGuest, authorized };
};
