import React from 'react';

import { guestSessionLifecyclePhase, toGuestSessionSnapshot } from '@/lib/guests/host-bridge';
import { frameContext, frameContextLimit, frameSessionFields, sameFrameContextReading, sameFrameSessionFields, selectFrameContextReading } from '@/lib/guests/session-usage';
import { selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useSessionMessagesSelector, useSessionSelector, useSessionStatus } from '@/sync/sync-context';

export const useGuestPaneSession = (sessionId: string | null | undefined, directory: string | undefined, fallbackTitle: string | undefined) => {
  const session = useSessionSelector(sessionId, directory, frameSessionFields, sameFrameSessionFields);
  const sessionStatus = useSessionStatus(sessionId ?? '', directory);
  const contextReading = useSessionMessagesSelector(sessionId ?? '', directory, selectFrameContextReading, sameFrameContextReading);
  const contextLimit = useConfigStore((state) => frameContextLimit(contextReading, selectProvidersForDirectory(state, directory)));
  const context = React.useMemo(() => frameContext(contextReading, contextLimit), [contextReading, contextLimit]);
  const sessionBusy = sessionStatus?.type === 'busy' || sessionStatus?.type === 'retry';
  const lifecyclePhase = guestSessionLifecyclePhase(sessionStatus);
  const sessionTitle = session?.title ?? fallbackTitle;
  const baseSessionSnapshot = React.useMemo(
    () => toGuestSessionSnapshot(
      sessionId
        ? { id: session?.id ?? sessionId, title: sessionTitle, busy: sessionBusy, model: session?.model, agent: session?.agent }
        : null,
    ),
    [sessionId, session?.agent, session?.id, session?.model, sessionBusy, sessionTitle],
  );
  const sessionTokens = session?.tokens ?? null;
  const sessionSnapshot = React.useMemo(
    () => (baseSessionSnapshot ? { ...baseSessionSnapshot, context, tokens: sessionTokens } : null),
    [baseSessionSnapshot, context, sessionTokens],
  );
  return { sessionBusy, lifecyclePhase, baseSessionSnapshot, sessionSnapshot };
};
