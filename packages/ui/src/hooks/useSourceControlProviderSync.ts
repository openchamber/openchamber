
import React from 'react';

import type { SourceControlAPI } from '@/lib/api/types';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { getSourceControlAuthKey, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';

export const useSourceControlProviderSync = (
  sourceControl: Pick<SourceControlAPI, 'providers' | 'authInstances' | 'authStatus'>,
): void => {
  const refresh = useSourceControlProviderRegistry((state) => state.refresh);
  const refreshAuth = useSourceControlAuthStore((state) => state.refreshAll);

  React.useEffect(() => {
    const onFocus = () => {
      const { byId } = useSourceControlProviderRegistry.getState();
      const { identities, entries, refreshStatus } = useSourceControlAuthStore.getState();
      for (const identity of identities) {
        if (!byId.get(identity.provider)?.auth.login) continue;
        const entry = entries[getSourceControlAuthKey(identity)];
        if (entry?.status?.connected === false || (entry?.isLoading && !entry.status)) {
          void refreshStatus(sourceControl, identity, { force: true, recheckAfterPending: true });
        }
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [sourceControl]);

  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type !== 'source-control-providers-changed' && event.type !== 'event-stream-ready') return;
    void refresh(sourceControl);
    void refreshAuth(sourceControl, { force: true });
  }), [refresh, refreshAuth, sourceControl]);
};
