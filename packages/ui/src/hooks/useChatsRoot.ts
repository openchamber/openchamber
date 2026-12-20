import React from 'react';
import { ensureChatsRootDirectory, getChatsRoot, hasConfirmedChatsRoot, subscribeChatsRoot } from '@/lib/chatDirectories';

export const useChatsRoot = (): string | null => React.useSyncExternalStore(subscribeChatsRoot, getChatsRoot, getChatsRoot);

export function useChatsRootLookup(enabled: boolean) {
  const root = useChatsRoot();
  const confirmed = React.useSyncExternalStore(subscribeChatsRoot, hasConfirmedChatsRoot, hasConfirmedChatsRoot);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    setFailed(false);
    if (!enabled || confirmed) return;
    let current = true;
    ensureChatsRootDirectory().catch(() => {
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
  }, [enabled, confirmed, attempt]);
  const retry = React.useCallback(() => setAttempt((value) => value + 1), []);
  return { root: confirmed ? root : null, failed, retry };
}
