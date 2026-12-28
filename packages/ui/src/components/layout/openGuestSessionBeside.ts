import { HostRequestError } from '@openchamber/sdk';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { openGuestSurfaceInContextWindow } from '@/lib/contextWindow/owner';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { openGuestSideChat } from '@/lib/guests/open-surface';
import { canOpenGuestSessionBeside } from '@/lib/guests/ready-features';
import { requestGuestSessionFocus } from '@/lib/router/messageFocus';
import { zoneOfMode } from '@/lib/workspace/zones';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAllSyncSessionMap } from '@/sync/sync-refs';
import { isZoneCoveredByPage, useRightSlotStore } from './rightSlot';

export const openGuestSessionBeside = async (sessionId: string, messageId?: string): Promise<void> => {
  if (!canOpenGuestSessionBeside()) throw new HostRequestError('UNSUPPORTED', 'This OpenChamber surface has no side chat.');
  const session = getAllSyncSessionMap().get(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (!session?.directory) throw new HostRequestError('NO_SESSION', 'Session is not available.');
  const { chatCovered } = useRightSlotStore.getState();
  if (!chatCovered && useSessionUIStore.getState().currentSessionId === sessionId) {
    if (messageId) requestGuestSessionFocus(sessionId, messageId);
    return;
  }
  const directory = resolveEffectiveDirectory();
  if (!directory) throw new HostRequestError('NO_DIRECTORY', 'No chat or project is open.');
  const { detached } = useContextWindowStore.getState();
  if (!detached && isZoneCoveredByPage(zoneOfMode(useUIStore.getState().contextSurfaceZones, 'chat'), chatCovered)) {
    throw new HostRequestError('UNSUPPORTED', 'The current page covers the side chat.');
  }
  const chat = { sessionId, sessionDirectory: session.directory, title: session.title || sessionId, messageId };
  const opened = detached ? await openGuestSurfaceInContextWindow(directory, chat) : openGuestSideChat(directory, chat);
  if (!opened.ok) throw new HostRequestError(opened.code, opened.message);
};
