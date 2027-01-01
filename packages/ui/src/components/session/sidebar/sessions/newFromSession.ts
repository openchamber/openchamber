import { toast } from '@/components/ui';
import { isVSCodeRuntime } from '@/lib/desktop';
import { requestGuestPageLeave } from '@/lib/guests/page-dirty';
import { captureGuestPromptSelection } from '@/lib/guests/start-session';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { probeFolder } from '@/lib/locations/folderPresence';
import { upstreamKeyOf } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import type { LeadAvatar } from '@/lib/leadAvatar';
import { getLeadAvatar, withLeadAvatar, withSessionLead } from '@/lib/sessionLead';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { useUIStore } from '@/stores/useUIStore';
import { permissionModeForNewSession } from '@/stores/utils/permissionAutoAccept';
import { hasBackgroundWork, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSelectionStore } from '@/sync/selection-store';
import { createSession } from '@/sync/session-actions';
import { hideSessionsUntilSettled } from '@/sync/session-optimistic-edits';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { resolveSessionSubtreeIds, runSessionSubtreeAction } from './sessionSubtreeActions';

type Translate = (key: I18nKey, params?: I18nParams) => string;
type OpenSession = (created: Session) => void;

export type NewSessionKind = 'lead' | 'session';
export type NewSessionPlace = 'beside' | 'inPlace';

export const canStartFromSession = (session: Session): boolean => (
  !isVSCodeRuntime() && !session.time?.archived && !session.parentID && !isOperatorChildSession(session)
);

type TreeState =
  | { state: 'idle'; descendantIds: string[] }
  | { state: 'running' }
  | { state: 'unknown' };

const readTreeState = async (session: Session): Promise<TreeState> => {
  const descendantIds = await resolveSessionSubtreeIds(session.id, [], false);
  if (!descendantIds) return { state: 'unknown' };
  const ids = [session.id, ...descendantIds];

  const { entityById } = useGlobalSessionsStore.getState();
  const ownServer = upstreamKeyOf(session.directory);
  const directoryByServer = new Map([[ownServer, session.directory]]);
  for (const id of descendantIds) {
    const directory = entityById.get(id)?.directory;
    if (directory && !directoryByServer.has(upstreamKeyOf(directory))) directoryByServer.set(upstreamKeyOf(directory), directory);
  }
  const answers = await Promise.all([...directoryByServer].map(async ([server, directory]) => (
    { server, statuses: await opencodeClient.getActiveSessionStatuses(directory) }
  )));
  if (answers.some(({ server, statuses }) => server === ownServer && statuses === null)) return { state: 'unknown' };

  const active = new Set(useGlobalSessionStatusStore.getState().activeSessionIds);
  for (const { statuses } of answers) for (const id of Object.keys(statuses ?? {})) active.add(id);
  const running = ids.some((id) => active.has(id) || hasBackgroundWork(id, active));
  return running ? { state: 'running' } : { state: 'idle', descendantIds };
};

const selectionOf = (old: Session, directory: string) => {
  const isOpen = useSessionUIStore.getState().currentSessionId === old.id;
  if (!old.model && !isOpen && traitsOf(directory).ownServer) return null;
  return captureGuestPromptSelection(old.id, directory);
};

const metadataFor = (kind: NewSessionKind, avatar: LeadAvatar | null) => {
  if (kind === 'session') return undefined;
  const now = Date.now();
  const marked = withSessionLead({}, true, now);
  return avatar ? withLeadAvatar(marked, now, avatar) : marked;
};

const createLike = async (old: Session, directory: string, kind: NewSessionKind, place: NewSessionPlace): Promise<Session | null> => {
  const avatar = kind === 'lead' && place === 'inPlace' ? getLeadAvatar(old) : null;
  const selection = selectionOf(old, directory);
  const agent = selection?.agentName ?? old.agent;
  const created = await createSession(
    avatar ? old.title.trim() || undefined : undefined,
    directory,
    metadataFor(kind, avatar),
    undefined,
    {
      model: selection ? { providerID: selection.providerID, id: selection.modelID, variant: selection.variant } : undefined,
      agent,
    },
    'preserve',
  );
  if (!created) return null;

  if (selection) {
    const selections = useSelectionStore.getState();
    selections.saveSessionModelSelection(created.id, selection.providerID, selection.modelID);
    if (agent) {
      selections.saveSessionAgentSelection(created.id, agent);
      selections.saveAgentModelForSession(created.id, agent, selection.providerID, selection.modelID);
      selections.saveAgentModelVariantForSession(created.id, agent, selection.providerID, selection.modelID, selection.variant);
    }
  }
  const permissionMode = permissionModeForNewSession(undefined, traitsOf(directory).isolated, useUIStore.getState().permissionDefaultMode);
  if (permissionMode) {
    void import('@/stores/permissionStore')
      .then(({ usePermissionStore }) => usePermissionStore.getState().setSessionMode(created.id, permissionMode))
      .catch((error) => console.warn('[new-from-session] failed to apply the default permission mode:', error));
  }
  return created;
};

const show = (created: Session): void => {
  useUIStore.getState().closeMainSurfaces();
  useSessionUIStore.getState().setCurrentSession(created.id, resolveGlobalSessionDirectory(created));
};

const openBeside = (oldId: string, created: Session, open: OpenSession | undefined): void => {
  if (open) {
    open(created);
    return;
  }
  const tabs = useSessionTabsStore.getState();
  tabs.placeTabBeside(created.id, oldId, 'after');
  tabs.pinTab(created.id);
  show(created);
};

const takePlace = (oldId: string, created: Session, open: OpenSession | undefined): void => {
  const tabs = useSessionTabsStore.getState();
  const hadShownTab = !open && useUIStore.getState().sessionTabsEnabled && tabs.tabIds.includes(oldId);
  tabs.placeTabBeside(created.id, oldId, 'before');
  if (hadShownTab && useSessionUIStore.getState().currentSessionId !== oldId) return;
  if (open) {
    open(created);
    return;
  }
  if (!hadShownTab) tabs.pinTab(created.id);
  show(created);
};

const FAILURES = {
  lead: {
    create: 'sessions.sidebar.session.newLead.createFailed',
    archive: 'sessions.sidebar.session.newLead.notArchived',
  },
  session: {
    create: 'sessions.sidebar.session.newSession.createFailed',
    archive: 'sessions.sidebar.session.newSession.notArchived',
  },
} as const satisfies Record<NewSessionKind, Record<'create' | 'archive', I18nKey>>;

type NewSessionRequest = { kind: NewSessionKind; place: NewSessionPlace; open?: OpenSession };

const start = async (sessionId: string, { kind, place, open }: NewSessionRequest, t: Translate): Promise<void> => {
  const isCurrentRuntime = captureRuntimeInstance();
  const failures = FAILURES[kind];
  const leave = await requestGuestPageLeave();
  const old = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (!leave.allowed || !isCurrentRuntime() || !old || !canStartFromSession(old)) return;
  const directory = resolveGlobalSessionDirectory(old);
  if (!directory) {
    toast.error(t(failures.create));
    return;
  }

  const [before, folder] = await Promise.all([place === 'inPlace' ? readTreeState(old) : null, probeFolder(directory)]);
  if (!isCurrentRuntime()) return;
  if (before && before.state !== 'idle') {
    toast.error(t(before.state === 'running' ? 'sessions.sidebar.session.newLead.running' : 'sessions.sidebar.session.newLead.unchecked'));
    return;
  }
  if (folder === 'missing') {
    toast.error(t(failures.create), { description: t('sessions.folderGone.mark') });
    return;
  }

  const created = await createLike(old, directory, kind, place);
  if (!isCurrentRuntime()) return;
  if (!created) {
    toast.error(t(failures.create));
    return;
  }
  if (!before) {
    leave.run(() => openBeside(old.id, created, open));
    return;
  }

  const release = hideSessionsUntilSettled([old.id, ...before.descendantIds]);
  try {
    leave.run(() => takePlace(old.id, created, open));
    const now = await readTreeState(old);
    if (!isCurrentRuntime()) return;
    if (now.state !== 'idle') {
      toast.error(t(failures.archive));
      return;
    }
    await runSessionSubtreeAction('archive', old, now.descendantIds, useSessionUIStore.getState(), t);
  } finally {
    release();
  }
};

const starting = new Set<string>();

export const startFromSession = async (sessionId: string, request: NewSessionRequest, t: Translate): Promise<void> => {
  const key = `${getRuntimeKey()}\n${sessionId}`;
  if (starting.has(key)) return;
  starting.add(key);
  try {
    await start(sessionId, request, t);
  } finally {
    starting.delete(key);
  }
};
