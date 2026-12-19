import { toast } from '@/components/ui';
import { getDescendantIds } from '@/components/session/sidebar/list/sessionCollection';
import { resolveSessionSubtreeIds, runSessionSubtreeAction, type SessionSubtreeAction } from '@/components/session/sidebar/sessions/sessionSubtreeActions';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { setSessionWorkState } from '@/sync/session-actions';
import { settleRunningOperatorChildren } from '@/sync/operator-children-done';
import { setSessionPinList } from '@/sync/session-pins';
import { getSessionPinList } from '@/lib/sessionPins';
import { DEFAULT_PIN_LIST } from '@/lib/sidebarSections';
import { requestPinTo } from '@/components/session/sidebar/sections/sectionActions';
import type { WorktreePin } from '@/components/session/sidebar/types';
import { saveWorktreePin } from '@/components/session/sidebar/works/worktreePin';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { nestedLineageProject } from '@/sync/session-admission';
import { getSessionDirectory } from '../mobileSessionFields';

type Translate = (key: I18nKey, params?: I18nParams) => string;

const childrenOfActiveSessions = (): Map<string, Session[]> => {
  const children = new Map<string, Session[]>();
  for (const session of useGlobalSessionsStore.getState().activeSessions) {
    if (!session.parentID) continue;
    children.set(session.parentID, [...(children.get(session.parentID) ?? []), session]);
  }
  return children;
};

export const openMobileSession = (sessionId: string, directory: string | null, projectId: string | null, close: () => void): void => {
  guardGuestPageLeave(() => {
    useUIStore.getState().closeMainSurfaces();
    if (projectId && !(directory && nestedLineageProject(sessionId, directory))) useProjectsStore.getState().setActiveProjectIdOnly(projectId);
    void useSessionUIStore.getState().setCurrentSession(sessionId, directory);
    close();
  });
};

export const selectMobileSession = (session: Session, projectId: string | null, close: () => void): void => {
  openMobileSession(session.id, getSessionDirectory(session) || null, projectId, close);
};

export const runMobileSubtreeAction = async (action: SessionSubtreeAction, session: Session, t: Translate): ReturnType<typeof runSessionSubtreeAction> => {
  const descendantIds = await resolveSessionSubtreeIds(session.id, getDescendantIds(childrenOfActiveSessions(), session.id), action === 'delete');
  if (!descendantIds) {
    toast.error(action === 'delete' ? t('sessions.sidebar.session.delete.error') : t('sessions.sidebar.session.archive.error'));
    return { succeededIds: [], failedIds: [session.id] };
  }
  const store = useSessionUIStore.getState();
  return runSessionSubtreeAction(
    action,
    session,
    descendantIds,
    { archiveSession: store.archiveSession, archiveSessions: store.archiveSessions, deleteSession: store.deleteSession, deleteSessions: store.deleteSessions },
    t,
  );
};

export const toggleMobileSessionWork = async (session: Session, sessionsInWork: readonly Session[], t: Translate): Promise<void> => {
  try {
    if (sessionsInWork.length === 0) {
      await setSessionWorkState(session.id, getSessionDirectory(session) || null, 'open');
      return;
    }
    if (!await settleRunningOperatorChildren(sessionsInWork.map((entry) => entry.id))) return;
    for (const entry of sessionsInWork) {
      await setSessionWorkState(entry.id, getSessionDirectory(entry) || getSessionDirectory(session) || null, 'done');
    }
  } catch {
    toast.error(t('sessions.sidebar.session.work.updateFailed'));
  }
};

export const toggleMobileSessionPin = (session: Session, pinned: boolean, t: Translate): void => {
  const directory = getSessionDirectory(session);
  if (!directory) return;
  const target = { directory, sessionId: session.id };
  requestPinTo({
    current: pinned ? getSessionPinList(session) ?? DEFAULT_PIN_LIST : null,
    pin: (list) => { setSessionPinList(target, true, list).catch(() => toast.error(t('sessions.sidebar.session.pin.pinFailed'))); },
    unpin: () => { setSessionPinList(target, false, null).catch(() => toast.error(t('sessions.sidebar.session.pin.unpinFailed'))); },
  });
};

export const changeMobileWorktreePin = (pin: WorktreePin, t: Translate): void => {
  requestPinTo({
    title: t('sessions.sidebar.work.menu.pinWorktreeTo'),
    unpinLabel: t('sessions.sidebar.work.menu.unpinWorktree'),
    current: pin.list,
    pin: (list) => { void saveWorktreePin(pin.directory, true, list, t); },
    unpin: () => { void saveWorktreePin(pin.directory, false, null, t); },
  });
};

export const renameMobileSession = async (sessionId: string, title: string, t: Translate): Promise<void> => {
  try {
    await useSessionUIStore.getState().updateSessionTitle(sessionId, title);
  } catch {
    toast.error(t('mobile.sessions.renameError'));
  }
};
