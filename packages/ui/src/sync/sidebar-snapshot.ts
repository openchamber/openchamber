import { hasConfirmedChatsRoot } from '@/lib/chatDirectories';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { persistGlobalSessionSnapshot, persistManagedChatSessions } from './persist-cache';

export const persistSidebarProjection = (): void => {
  const state = useGlobalSessionsStore.getState();
  if (!state.hasLoaded || !hasConfirmedChatsRoot()) return;
  persistGlobalSessionSnapshot(state.activeSessions);
  if (state.managedChatsHydrated) persistManagedChatSessions(state.activeSessions);
};
