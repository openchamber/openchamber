import React from 'react';

import { clearGuestPageDirty, setGuestPageDirty } from '@/lib/guests/page-dirty';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';

export const useGuestPageDirtyToken = (args: {
  enabled: boolean;
  guestEnabled: boolean;
  guestId: string;
  frameKey: string;
  src: string | null;
  srcDoc: string | undefined;
}) => {
  const { enabled, guestEnabled, guestId, frameKey, src, srcDoc } = args;
  const tokenRef = React.useRef<symbol>(Symbol());
  const loadedOnceRef = React.useRef(false);
  const helloSinceLoadRef = React.useRef(false);
  const reportedSinceHelloRef = React.useRef(false);

  React.useEffect(() => {
    loadedOnceRef.current = false;
    helloSinceLoadRef.current = false;
    reportedSinceHelloRef.current = false;
    tokenRef.current = Symbol();
    const clearCurrent = () => {
      clearGuestPageDirty(tokenRef.current);
    };
    if (!enabled || !guestEnabled) {
      return clearCurrent;
    }
    const unsubscribeRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey: next, previousRuntimeKey }) => {
      if (next !== previousRuntimeKey) clearCurrent();
    });
    return () => {
      unsubscribeRuntime();
      clearCurrent();
    };
  }, [enabled, frameKey, guestEnabled, guestId, src, srcDoc]);

  const handleHello = React.useCallback(() => {
    if (!enabled) return;
    if (loadedOnceRef.current) helloSinceLoadRef.current = true;
    reportedSinceHelloRef.current = false;
  }, [enabled]);

  const handleLoad = React.useCallback(() => {
    if (!enabled) return;
    if (!loadedOnceRef.current) {
      loadedOnceRef.current = true;
      helloSinceLoadRef.current = false;
      reportedSinceHelloRef.current = false;
      return;
    }
    helloSinceLoadRef.current = false;
    if (reportedSinceHelloRef.current) {
      reportedSinceHelloRef.current = false;
      return;
    }
    clearGuestPageDirty(tokenRef.current);
    tokenRef.current = Symbol();
  }, [enabled]);

  const clear = React.useCallback(() => {
    helloSinceLoadRef.current = false;
    reportedSinceHelloRef.current = false;
    clearGuestPageDirty(tokenRef.current);
  }, []);

  const report = React.useCallback((runtimeKey: string, requestingGuestId: string, dirty: boolean, reason?: string) => {
    if (!enabled) return;
    if (helloSinceLoadRef.current && !reportedSinceHelloRef.current) {
      clearGuestPageDirty(tokenRef.current);
      tokenRef.current = Symbol();
      helloSinceLoadRef.current = false;
    }
    reportedSinceHelloRef.current = dirty;
    setGuestPageDirty(tokenRef.current, { guestId: requestingGuestId, runtimeKey, dirty, reason });
  }, [enabled]);

  return React.useMemo(() => ({ handleHello, handleLoad, clear, report }), [clear, handleHello, handleLoad, report]);
};
