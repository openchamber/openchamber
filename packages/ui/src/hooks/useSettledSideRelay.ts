import React from 'react';

import { findSideRelay, type SideRelay } from '@/lib/relay/side-relay';
import { afterDelay } from '@/lib/timing/afterDelay';

const RETRY_MS = 2_000;

export const useSettledSideRelay = (found: SideRelay | null): SideRelay | null => {
  const [settled, setSettled] = React.useState<{ found: SideRelay; relay: SideRelay | null } | null>(null);
  React.useEffect(() => {
    if (found?.kind !== 'unknown') return;
    let open = true;
    let cancel: () => void = () => undefined;
    const retry = () => {
      cancel = afterDelay(RETRY_MS, () => void findSideRelay().then((relay) => {
        if (!open) return;
        if (relay?.kind === 'unknown') retry();
        else setSettled({ found, relay });
      }));
    };
    retry();
    return () => {
      open = false;
      cancel();
    };
  }, [found]);
  return settled !== null && settled.found === found ? settled.relay : found;
};
