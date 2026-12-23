import type { useGlobalSessionsStore } from './useGlobalSessionsStore';
import { notifyArchivedRevertMessageIDChanged, setArchivedRevertMessageIDResolver } from '@/sync/session-revert-resolver';

type GlobalStore = typeof useGlobalSessionsStore;

export const installArchivedRevertResolver = (store: GlobalStore): void => {
  setArchivedRevertMessageIDResolver((sessionId) => {
    const session = store.getState().entityById.get(sessionId);
    return session?.time?.archived ? session.revert?.messageID : undefined;
  });
  store.subscribe((state, previous) => {
    if (state.archivedSessions === previous.archivedSessions) return;
    const previousReverts = new Map(previous.archivedSessions.map((session) => [session.id, session.revert?.messageID]));
    for (const session of state.archivedSessions) {
      if (previousReverts.get(session.id) !== session.revert?.messageID) notifyArchivedRevertMessageIDChanged(session.id);
    }
    const currentIds = new Set(state.archivedSessions.map((session) => session.id));
    for (const session of previous.archivedSessions) {
      if (!currentIds.has(session.id)) notifyArchivedRevertMessageIDChanged(session.id);
    }
  });
};
