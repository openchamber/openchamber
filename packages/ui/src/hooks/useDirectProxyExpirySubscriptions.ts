import { useEffect } from 'react';

import { useDirectProxyExpiryStore } from '@/lib/direct-proxy-expiry';
import { subscribeDirectProxyLogin } from '@/lib/direct-proxy-sign-in';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

const settlingLoginStatuses = new Set(['verified', 'identity-mismatch', 'removed', 'retired', 'not-opted-in']);

export const useDirectProxyExpirySubscriptions = (hostId: string | null): void => {
  const clear = useDirectProxyExpiryStore((state) => state.clear);

  useEffect(() => subscribeRuntimeEndpointChanged((detail) => {
    if (detail.runtimeKey !== detail.previousRuntimeKey) clear();
  }), [clear]);

  useEffect(() => {
    if (!hostId) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void subscribeDirectProxyLogin(hostId, (result) => {
      if (settlingLoginStatuses.has(result.status)) clear(hostId);
    }).then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [hostId, clear]);
};
