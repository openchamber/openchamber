import React from 'react';

import { MenuDisabledReason } from './menu-disabled-reason';

export function MenuAvailability({ reason, children }: { reason: string | null; children: React.ReactNode }) {
  return <MenuDisabledReason.Provider value={reason}>
    {reason && <div className="px-2 py-1 typography-meta text-muted-foreground">{reason}</div>}
    {children}
  </MenuDisabledReason.Provider>;
}
