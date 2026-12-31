import React from 'react';

import { useReachedCurrentServer } from '@/components/connection/connectionRecovery';
import { useLatestRef } from '@/hooks/useLatestRef';
import { subscribeOtherRuntimeServer } from '@/lib/runtime-server-identity';
import { useServerAvailabilityStore } from '@/lib/serverAvailability';
import { afterDelay } from '@/lib/timing/afterDelay';

const RECHECK_INTERVAL_MS = 60_000;

/**
 * While a server the phone has already reached stops answering, looks for it on
 * its other saved routes, now and once a minute. A restarted desktop listens on
 * a new port, so the address in use can stay dead with the server back up.
 * Another server answering at the address in use starts the same search.
 */
export const useUnreachableRouteRecheck = (recheck: (() => Promise<void>) | null): void => {
  const reached = useReachedCurrentServer();
  const unanswered = useServerAvailabilityStore((state) => state.unavailable === 'server');
  const recheckRef = useLatestRef(recheck);

  const watching = recheck !== null;
  React.useEffect(() => {
    if (!watching) return;
    return subscribeOtherRuntimeServer(() => void recheckRef.current?.().catch(() => undefined));
  }, [recheckRef, watching]);

  const wanted = recheck !== null && reached && unanswered;
  React.useEffect(() => {
    if (!wanted) return;
    let stopped = false;
    let cancelWait = () => {};
    const run = async () => {
      if (document.visibilityState !== 'hidden') await recheckRef.current?.().catch(() => undefined);
      if (!stopped) cancelWait = afterDelay(RECHECK_INTERVAL_MS, () => void run());
    };
    void run();
    return () => {
      stopped = true;
      cancelWait();
    };
  }, [recheckRef, wanted]);
};
