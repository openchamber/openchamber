import React from 'react';
import { z } from 'zod';

import { useGuestsStore } from '@/lib/guests/store';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { runtimeFetch } from '@/lib/runtime-fetch';

const removalsSchema = z.object({ pending: z.array(z.string()) });

const fetchRemovals = async (): Promise<string[]> => {
  const response = await runtimeFetch('/api/guests/sync-removals', { headers: { Accept: 'application/json' } });
  if (!response.ok) return [];
  const parsed = removalsSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data.pending : [];
};

export const keepSyncedExtension = async (id: string): Promise<boolean> => {
  const response = await runtimeFetch(`/api/guests/${encodeURIComponent(id)}/sync-removal/keep`, { method: 'POST' });
  return response.ok;
};

export type SyncRemoval = { id: string; name: string };

export const useSyncRemovals = (enabled: boolean) => {
  const [pending, setPending] = React.useState<string[]>([]);
  const guests = useGuestsStore((state) => state.guests);
  const reload = React.useCallback(() => {
    void fetchRemovals().then(setPending).catch(() => setPending([]));
  }, []);
  React.useEffect(() => {
    if (!enabled) return undefined;
    reload();
    return subscribeOpenchamberEvents((event) => {
      if (event.type === 'account-sync-changed' || event.type === 'event-stream-ready') reload();
    });
  }, [enabled, reload]);
  const names = new Map(guests.map((guest) => [guest.id, guest.name]));
  return { removals: pending.map((id) => ({ id, name: names.get(id) ?? id })), reload };
};
