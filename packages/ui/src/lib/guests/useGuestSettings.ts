import React from 'react';
import type { GuestHostSurface, GuestSettings } from '@openchamber/sdk';
import { useShallow } from 'zustand/react/shallow';

import { useGuestOauthStore } from './oauth-store';
import type { InstalledGuest } from './types';

const declaredSettings = (guest: InstalledGuest | null, values: GuestSettings = {}): GuestSettings => {
  const extension = guest?.settings?.flatMap(({ fields }) => fields).filter((field) => {
    if (field.type === 'select') return field.options.some(({ value }) => value === values[field.id]);
    return field.type === 'boolean' ? ['true', 'false'].includes(values[field.id]) : !field.secret;
  }) ?? [];
  const integration = guest?.integration?.settings?.filter(({ secret }) => !secret) ?? [];
  return Object.fromEntries([...extension, ...integration]
    .filter(({ id }) => Object.hasOwn(values, id)).map(({ id }) => [id, values[id]]));
};

export const useGuestSettings = (guest: InstalledGuest | null, surface: GuestHostSurface): GuestSettings => {
  const guestId = guest?.id;
  const refresh = useGuestOauthStore((state) => state.refresh);
  const needsRead = Boolean(guest?.settings ? surface === 'file' : guest?.integration);
  React.useEffect(() => {
    if (guestId && needsRead) void refresh(guestId);
  }, [guestId, guest?.revision, needsRead, refresh]);
  return useGuestOauthStore(useShallow((state) => declaredSettings(guest, guestId ? state.byId[guestId]?.settings : undefined)));
};
