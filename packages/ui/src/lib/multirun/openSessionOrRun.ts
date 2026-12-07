import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { buildMultiRunIndex, readMultiRunIdentityWith } from './runs';
import { resolveLegacyScope } from './useMultiRuns';

const openChat = (sessionId: string): void => { void openSessionLink(sessionId, null); };

export const openSessionOrRun = (sessionId: string, openSessionChat: (sessionId: string) => void = openChat): void => {
  const { activeSessions, archivedSessions } = useGlobalSessionsStore.getState();
  const linked = activeSessions.find((session) => session.id === sessionId) ?? archivedSessions.find((session) => session.id === sessionId);
  const runKey = linked ? readMultiRunIdentityWith(linked, resolveLegacyScope)?.key : undefined;
  if (!runKey) {
    openSessionChat(sessionId);
    return;
  }
  if (buildMultiRunIndex(activeSessions, resolveLegacyScope).runs.has(runKey)) {
    useUIStore.getState().setRunOverviewKey(runKey);
    return;
  }
  const kept = activeSessions.find((session) => !session.parentID && readMultiRunIdentityWith(session, resolveLegacyScope)?.key === runKey);
  openSessionChat(kept?.id ?? sessionId);
};
