import { useSessionUIStore } from '@/sync/session-ui-store';
import { spaceOfCreationRequest } from '@/lib/spaces/space-creation-requests';
import { normalizePath } from '../utils';

export const useOpenSidebarTargets = (nestedSessionIds: ReadonlySet<string>) => {
  const openDraftDirectory = useSessionUIStore((state) => (
    !state.currentSessionId && state.newSessionDraft.open && state.newSessionDraft.target === 'project'
      ? normalizePath(state.newSessionDraft.directoryOverride ?? null)
      : null
  ));
  const openNestedSessionId = useSessionUIStore((state) => (
    state.currentSessionId && nestedSessionIds.has(state.currentSessionId) ? state.currentSessionId : null
  ));
  const openDraftSpaceId = useSessionUIStore((state) => (
    !state.currentSessionId && state.newSessionDraft.open ? spaceOfCreationRequest(state.newSessionDraft.pendingWorktreeRequestId) : null
  ));
  return { openDraftDirectory, openNestedSessionId, openDraftSpaceId };
};
