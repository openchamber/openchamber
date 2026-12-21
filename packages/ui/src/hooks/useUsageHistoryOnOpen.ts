import React from 'react';

import { useUsageHistoryStore } from '@/components/views/usage/usageHistoryStore';

export function useUsageHistoryOnOpen(enabled: boolean): () => Promise<void> {
  const refresh = useUsageHistoryStore((store) => store.refresh);
  const cleared = useUsageHistoryStore((store) => store.runtimeKey === null);
  const loadedOnOpen = React.useRef(false);
  React.useEffect(() => {
    if (!enabled || (loadedOnOpen.current && !cleared)) return;
    loadedOnOpen.current = true;
    void refresh();
  }, [cleared, enabled, refresh]);
  return refresh;
}
