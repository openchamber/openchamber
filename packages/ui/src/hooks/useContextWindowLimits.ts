import React from 'react';

import {
  findAnsweringModelKey,
  findSessionModelKey,
  resolveContextLimits,
  type ContextWindowLimits,
} from '@/lib/routing/contextWindowLimits';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectorySync, useSessionSelector } from '@/sync/sync-context';

export const useContextWindowLimits = (sessionId: string | null, directory?: string): ContextWindowLimits => {
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const currentModelId = useConfigStore((state) => state.currentModelId);
  const getCurrentModel = useConfigStore((state) => state.getCurrentModel);
  const providers = useConfigStore((state) => state.providers);

  const sessionModelKey = useSessionSelector(
    sessionId,
    directory,
    React.useCallback((session) => (sessionId ? findSessionModelKey(session) : null), [sessionId]),
  );
  const answeringModelKey = useDirectorySync(
    React.useCallback((state) => (
      sessionId ? findAnsweringModelKey(state.message[sessionId] ?? []) : null
    ), [sessionId]),
    directory,
  );

  return React.useMemo(() => {
    return resolveContextLimits({
      answeringModelKey,
      sessionModelKey,
      fallbackLimit: getCurrentModel()?.limit,
      providers,
    });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the getter's output tracks the selected model ids
  }, [answeringModelKey, sessionModelKey, currentProviderId, currentModelId, getCurrentModel, providers]);
};
