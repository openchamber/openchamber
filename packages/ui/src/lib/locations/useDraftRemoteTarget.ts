import { useShallow } from 'zustand/react/shallow';

import { draftSpaceTarget, type DraftSpaceTarget } from '@/lib/spaces/space-creation-requests';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const useDraftRemoteTarget = (): DraftSpaceTarget | null => {
  const requestId = useSessionUIStore((s) => (s.currentSessionId === null && s.newSessionDraft?.open ? s.newSessionDraft.pendingWorktreeRequestId ?? null : null));
  return useSpacesStore(useShallow((s) => draftSpaceTarget(requestId, s.journey)));
};
