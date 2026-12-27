import type React from 'react';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { isVSCodeRuntime } from '@/lib/desktop';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { upstreamRootDirectory } from '@/lib/locations/location';
import { movedToOf } from '@/lib/locations/machine-work-api';
import { appOwnOrigins } from '@/lib/router/appOrigins';
import { requestMessageFocus } from '@/lib/router/messageFocus';
import { openSessionLink, openSessionOnMachine } from '@/lib/router/openSessionFromRoute';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { parseSessionLink } from '@/lib/sessionLinks';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { admitUnlistedSession } from '@/sync/unlisted-session';

let clicks = 0;

function openInMainChat(sessionId: string, nodeId: string | null | undefined, onNavigate?: () => void, messageId: string | null = null) {
  if (nodeId) {
    void openSessionOnMachine(sessionId, nodeId).then((opened) => { if (opened) onNavigate?.(); });
    return;
  }
  onNavigate?.();
  void openSessionLink(sessionId, messageId);
}

const listed = (sessionId: string) => useGlobalSessionsStore.getState().entityById.get(sessionId);

async function directoryOf(sessionId: string, nodeId: string | null | undefined, isCurrent: () => boolean) {
  if (!listed(sessionId)) {
    const machineRoot = nodeId ? upstreamRootDirectory(`node:${nodeId}`) : null;
    if (nodeId && !machineRoot) return null;
    const { currentSessionDirectory } = useSessionUIStore.getState();
    const source = machineRoot ? { machineRoot } : { activeDirectory: currentSessionDirectory ?? undefined };
    await admitUnlistedSession(sessionId, source, isCurrent).catch(() => null);
  }
  const session = listed(sessionId);
  return session && !movedToOf(session.metadata, sessionId) ? resolveGlobalSessionDirectory(session) : null;
}

type Target = { sessionId: string; nodeId?: string | null; messageId?: string | null };

export async function openLeadSession({ sessionId, nodeId, messageId }: Target, leave?: () => void) {
  if (leave) {
    openInMainChat(sessionId, nodeId, leave, messageId);
    return;
  }
  const click = ++clicks;
  const sameRuntime = captureRuntimeInstance();
  const openChat = useSessionUIStore.getState().currentSessionId;
  const isCurrent = () => click === clicks && sameRuntime() && useSessionUIStore.getState().currentSessionId === openChat;
  const directory = sessionId === openChat ? null : await directoryOf(sessionId, nodeId, isCurrent);
  if (!isCurrent()) return;
  if (!directory) {
    openInMainChat(sessionId, nodeId, undefined, messageId);
    return;
  }
  const title = listed(sessionId)?.title?.trim();
  openSessionInSidePanel(sessionId, directory, title || formatMessage(useI18nStore.getState().dictionary, 'sessions.sidebar.session.untitled'));
  if (messageId) requestMessageFocus(sessionId, messageId);
}

export function openLeadLink(event: React.MouseEvent, leave?: () => void) {
  if (event.defaultPrevented || event.button !== 0 || isVSCodeRuntime() || !(event.target instanceof Element)) return;
  const href = event.target.closest('a[href]')?.getAttribute('href');
  const target = href ? parseSessionLink(href, appOwnOrigins()) : null;
  if (!href || !target) return;
  if (/^https?:/i.test(href) && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  event.preventDefault();
  event.stopPropagation();
  void openLeadSession(target, leave);
}
