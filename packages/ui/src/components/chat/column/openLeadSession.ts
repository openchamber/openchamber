import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { upstreamRootDirectory } from '@/lib/locations/location';
import { movedToOf } from '@/lib/locations/machine-work-api';
import { openSessionLink, openSessionOnMachine } from '@/lib/router/openSessionFromRoute';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { admitUnlistedSession } from '@/sync/unlisted-session';

let clicks = 0;

function openInMainChat(sessionId: string, nodeId: string | null | undefined, onNavigate?: () => void) {
  if (nodeId) {
    void openSessionOnMachine(sessionId, nodeId).then((opened) => { if (opened) onNavigate?.(); });
    return;
  }
  onNavigate?.();
  void openSessionLink(sessionId, null);
}

async function directoryOf(sessionId: string, nodeId: string | null | undefined, isCurrent: () => boolean) {
  const { entityById } = useGlobalSessionsStore.getState();
  const listed = entityById.get(sessionId);
  if (listed) return movedToOf(listed.metadata, sessionId) ? null : resolveGlobalSessionDirectory(listed);
  const machineRoot = nodeId ? upstreamRootDirectory(`node:${nodeId}`) : null;
  if (nodeId && !machineRoot) return null;
  const { currentSessionDirectory } = useSessionUIStore.getState();
  return admitUnlistedSession(sessionId, machineRoot ? { machineRoot } : { activeDirectory: currentSessionDirectory ?? undefined }, isCurrent).catch(() => null);
}

export async function openLeadSession(sessionId: string, nodeId: string | null | undefined, leave?: () => void) {
  if (leave) {
    openInMainChat(sessionId, nodeId, leave);
    return;
  }
  const click = ++clicks;
  const sameRuntime = captureRuntimeInstance();
  const openChat = useSessionUIStore.getState().currentSessionId;
  const isCurrent = () => click === clicks && sameRuntime() && useSessionUIStore.getState().currentSessionId === openChat;
  const directory = await directoryOf(sessionId, nodeId, isCurrent);
  if (!isCurrent()) return;
  if (!directory) {
    openInMainChat(sessionId, nodeId);
    return;
  }
  const title = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title?.trim();
  openSessionInSidePanel(sessionId, directory, title || formatMessage(useI18nStore.getState().dictionary, 'sessions.sidebar.session.untitled'));
}
