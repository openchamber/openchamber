import type { Session } from '@/lib/opencode/model';
import { nodeIdOfLocation, routesToUpstream, upstreamRootDirectory } from '@/lib/locations/location';
import { movedToOf, readSessionMoveRedirect } from '@/lib/locations/machine-work-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { isVSCodeBootstrapPresent } from '@/lib/vscodeBootstrap';
import { getBtwOriginalSessionID } from '@/lib/sessionBtwMetadata';
import { ensureGlobalSessionsLoaded, resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { getAdmissionNavigationRevision, useSessionUIStore } from '@/sync/session-ui-store';
import { setSessionOpener } from '@/sync/session-navigation';
import { admitUnlistedSession } from '@/sync/unlisted-session';
import { revealPanelQuestion } from '@/lib/workflows/panel';
import { requestMessageFocus } from './messageFocus';
import { toast } from 'sonner';

let redirecting = false;
let moveLookupRevision = 0;
export const isSessionOpenRedirect = (): boolean => redirecting;

export type SessionOpenOptions = {
  directory?: string | null;
  messageId?: string | null;
  requireKnownSession?: boolean;
  showHiddenMessage?: boolean;
  onArrive?: () => void;
};

type SessionOpenTarget = {
  sessionId: string;
  directory: string | null;
  btwParentId: string | null;
};

const btwParentOf = (session: Session | undefined): string | null => {
  const parentId = getBtwOriginalSessionID(session);
  return parentId && session && parentId !== session.id ? parentId : null;
};

const targetFor = (
  session: Session | undefined,
  fallbackId: string,
  parentExists: (parentId: string) => boolean,
): SessionOpenTarget => {
  const parentId = btwParentOf(session);
  const directory = session ? resolveGlobalSessionDirectory(session) : null;
  return parentId && parentExists(parentId)
    ? { sessionId: parentId, directory, btwParentId: parentId }
    : { sessionId: fallbackId, directory, btwParentId: null };
};

const selectTarget = (target: SessionOpenTarget, directoryHint: string | null, onArrive?: () => void): void => {
  const state = useSessionUIStore.getState();
  const directory = directoryHint ?? state.getDirectoryForSession(target.sessionId) ?? target.directory;
  const directoryChanged = directory !== null && directory !== state.currentSessionDirectory;
  if (state.currentSessionId !== target.sessionId || directoryChanged) {
    state.setCurrentSession(target.sessionId, directory, onArrive && { onSelected: onArrive });
  } else {
    onArrive?.();
  }
  if (target.btwParentId) {
    useBtwStore.getState().setPanelState(target.btwParentId, { collapsed: false });
  }
};

async function resolveMachineMove(requestedId: string) {
  const seen = new Set<string>();
  let id = requestedId;
  let destination: Awaited<ReturnType<typeof readSessionMoveRedirect>> = null;
  while (!seen.has(id) && seen.size < 12) {
    seen.add(id);
    const record = useGlobalSessionsStore.getState().entityById.get(id);
    const redirect = await readSessionMoveRedirect(id).catch(() => null) ?? movedToOf(record?.metadata, id);
    if (!redirect) return destination;
    destination = redirect;
    if (!redirect.key) return destination;
    id = redirect.sessionId;
  }
  return destination && { ...destination, key: null };
}

async function followMachineMove(requestedId: string, moveLookup: number, messageId: string | null, options: SessionOpenOptions, navigation: { revision: number }) {
  const isCurrent = captureRuntimeInstance();
  const startedFrom = useSessionUIStore.getState().currentSessionId;
  const destination = await resolveMachineMove(requestedId);
  if (!destination || !isCurrent() || moveLookup !== moveLookupRevision) return;
  const current = useSessionUIStore.getState().currentSessionId;
  const stillWaiting = current === startedFrom && navigation.revision === getAdmissionNavigationRevision();
  if (current !== null && current !== requestedId && !stillWaiting) return;
  if (!destination.key) {
    toast.info(formatMessage(useI18nStore.getState().dictionary, 'machineWork.moved.text', { machine: destination.machine }));
    return;
  }
  if (messageId) requestMessageFocus(destination.sessionId, messageId, options.showHiddenMessage);
  redirecting = true;
  try {
    await useSessionUIStore.getState().setCurrentSession(destination.sessionId, destination.key, { confirmedDirectory: true, onSelected: options.onArrive });
  } finally {
    redirecting = false;
  }
}

export async function openSession(sessionId: string, options: SessionOpenOptions = {}): Promise<void> {
  const requestedId = sessionId.trim();
  if (!requestedId) return;
  const moveLookup = ++moveLookupRevision;
  const navigation = { revision: getAdmissionNavigationRevision() };
  const messageId = options.messageId?.trim() || null;
  const listed = useGlobalSessionsStore.getState().entityById.get(requestedId);
  if (!isVSCodeBootstrapPresent() && /^ses_[A-Za-z0-9]{8,64}$/.test(requestedId)
    && (!listed || movedToOf(listed.metadata, requestedId) || options.directory == null)) {
    void followMachineMove(requestedId, moveLookup, messageId, options, navigation);
  }
  if (options.requireKnownSession) {
    const selectedBeforeLoad = useSessionUIStore.getState().currentSessionId;
    const snapshot = await ensureGlobalSessionsLoaded().catch(() => null);
    if (useSessionUIStore.getState().currentSessionId !== selectedBeforeLoad) return;
    if (!snapshot || ![...snapshot.activeSessions, ...snapshot.archivedSessions].some((session) => session.id === requestedId)) return;
  }

  if (messageId) requestMessageFocus(requestedId, messageId, options.showHiddenMessage);

  const initialStore = useGlobalSessionsStore.getState();
  const initialTarget = messageId
    ? { sessionId: requestedId, directory: null, btwParentId: null }
    : targetFor(initialStore.entityById.get(requestedId), requestedId, (parentId) => initialStore.entityById.has(parentId));
  selectTarget(initialTarget, options.directory?.trim() || null, options.onArrive);
  navigation.revision = getAdmissionNavigationRevision();

  const snapshot = await ensureGlobalSessionsLoaded().catch(() => null);
  if (!snapshot) return;

  const latest = useSessionUIStore.getState();
  if (latest.currentSessionId !== initialTarget.sessionId) return;

  const sessions = [...snapshot.activeSessions, ...snapshot.archivedSessions];
  const session = sessions.find((entry) => entry.id === requestedId);
  if (!session) return;

  const target = messageId
    ? { sessionId: requestedId, directory: resolveGlobalSessionDirectory(session), btwParentId: null }
    : targetFor(session, requestedId, (parentId) => sessions.some((entry) => entry.id === parentId));
  if (target.sessionId !== latest.currentSessionId) {
    redirecting = true;
    try {
      selectTarget(target, null, options.onArrive);
    } finally {
      redirecting = false;
    }
    return;
  }
  if (!target.directory || target.directory === latest.currentSessionDirectory) return;
  latest.setCurrentSession(target.sessionId, target.directory);
}

export function openSessionLink(sessionId: string, messageId: string | null): Promise<void> {
  return openSession(sessionId, { messageId });
}

export async function openSessionOnMachine(sessionId: string, nodeId: string): Promise<boolean> {
  const root = upstreamRootDirectory(`node:${nodeId}`);
  if (!root || nodeIdOfLocation(root) !== nodeId) return false;
  const isCurrent = captureRuntimeInstance();
  const navigation = getAdmissionNavigationRevision();
  const stillSelected = () => isCurrent() && navigation === getAdmissionNavigationRevision();
  const known = useGlobalSessionsStore.getState().entityById.get(sessionId);
  const cached = known?.id === sessionId ? resolveGlobalSessionDirectory(known) : null;
  const directory = cached && routesToUpstream(cached, `node:${nodeId}`)
    ? cached : await admitUnlistedSession(sessionId, { machineRoot: root }, stillSelected).catch(() => null);
  if (!directory || !stillSelected()) return false;
  await useSessionUIStore.getState().setCurrentSession(sessionId, directory, { confirmedDirectory: true });
  const state = useSessionUIStore.getState();
  return isCurrent() && state.currentSessionId === sessionId && state.currentSessionDirectory === directory;
}

export async function openSessionForNotice(sessionId: string, options: SessionOpenOptions = {}): Promise<void> {
  await openSession(sessionId, options);
  if (!options.messageId) revealPanelQuestion(sessionId, options.directory?.trim() || null);
}

export function openSessionFromRoute(sessionId: string): Promise<void> {
  return openSession(sessionId);
}

setSessionOpener((sessionId, directory) => {
  void openSession(sessionId, { directory });
});
