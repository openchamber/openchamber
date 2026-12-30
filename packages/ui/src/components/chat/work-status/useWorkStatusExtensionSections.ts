import React from 'react';

import { useGuestStatusSections } from '@/hooks/useGuestSurfaces';
import type { MachineGuest } from '@/lib/guests/machine-store';
import { extensionSectionId, type ExtensionSectionId } from './sections';

export type WorkStatusExtensionSections = {
  ids: ExtensionSectionId[];
  byId: ReadonlyMap<ExtensionSectionId, MachineGuest>;
};

export const useWorkStatusExtensionSections = (): WorkStatusExtensionSections => {
  const guests = useGuestStatusSections();
  return React.useMemo(() => {
    const byId = new Map<ExtensionSectionId, MachineGuest>();
    for (const guest of guests) byId.set(extensionSectionId(guest.id), guest);
    return { ids: [...byId.keys()], byId };
  }, [guests]);
};
