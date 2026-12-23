import React from 'react';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useDirectorySync } from '@/sync/sync-context';

export const useKnownSessionTitle = (sessionId: string | null): string | null => {
  const liveTitle = useDirectorySync(
    React.useCallback((state) => (
      sessionId ? state.session.find((session) => session.id === sessionId)?.title ?? null : null
    ), [sessionId]),
  );
  const globalTitle = useGlobalSessionsStore((state) => (
    sessionId ? state.entityById.get(sessionId)?.title ?? null : null
  ));
  return liveTitle ?? globalTitle;
};
