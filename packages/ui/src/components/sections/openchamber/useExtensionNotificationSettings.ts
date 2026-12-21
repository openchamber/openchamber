import React from 'react';

import { guestMay } from '@/lib/guests/capabilities';
import { setGuestNotifyEnabled } from '@/lib/guests/install';
import { reloadGuestCatalog } from '@/lib/guests/load-catalog';
import { useGuestsStore } from '@/lib/guests/store';
import { reportSettingsSaveState } from '@/lib/persistence';

export function useExtensionNotificationSettings(isVSCode: boolean) {
  const guests = useGuestsStore((state) => state.guests);
  const [busyGuestId, setBusyGuestId] = React.useState<string | null>(null);

  const notifyGuests = React.useMemo(
    () => (isVSCode ? [] : guests.filter((guest) => guest.capabilities.requested.includes('notify') && guestMay(guest, 'notify'))),
    [guests, isVSCode],
  );

  const toggleGuestNotify = React.useCallback(async (guestId: string, checked: boolean) => {
    setBusyGuestId(guestId);
    reportSettingsSaveState('saving');
    try {
      const saved = await setGuestNotifyEnabled(guestId, checked);
      if (!saved) {
        reportSettingsSaveState('error');
        return;
      }
      await reloadGuestCatalog();
      reportSettingsSaveState('saved');
    } catch {
      reportSettingsSaveState('error');
    } finally {
      setBusyGuestId((current) => (current === guestId ? null : current));
    }
  }, []);

  return { notifyGuests, busyGuestId, toggleGuestNotify };
}
