import React from 'react';

import { setPetSessionBusy } from '@/components/chat/pets/pet-signal';

export const usePetSessionSignal = (busy: boolean | null): void => {
  React.useEffect(() => {
    if (busy === null) return;
    setPetSessionBusy(busy);
    return () => setPetSessionBusy(false);
  }, [busy]);
};
