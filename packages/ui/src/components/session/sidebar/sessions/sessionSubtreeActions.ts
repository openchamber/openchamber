import type { ExternalToast } from 'sonner';
import type { Session } from '@/lib/opencode/model';
import { toast } from '@/components/ui';
import { KEEP_TOAST_REACHABLE_CLASS } from '@/components/ui/toast';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { takeSessionActionFailure } from '@/sync/session-action-failures';
import { describeSessionActionError } from './sessionActionError';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { readGlobalSessionLineage } from '@/stores/sessionLineage';
import { useSessionUIStore, type SessionUIState } from '@/sync/session-ui-store';
import { holdSessionsForDelete, useSessionsAwaitingDeleteStore } from '@/sync/session-optimistic-edits';
import { afterDelay } from '@/lib/timing/afterDelay';
import { ensureLineageLoaded } from '@/sync/session-children-window';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import { buildActiveSessionNode } from '../list/sessionCollection';
import type { SessionNode } from '../types';

type Translate = (key: I18nKey, params?: I18nParams) => string;

export type SessionSubtreeAction = 'archive' | 'delete';

export type SessionSubtreeStore = Pick<
  SessionUIState,
  'archiveSession' | 'archiveSessions' | 'deleteSessions'
>;

const DELETE_UNDO_WINDOW_MS = 5000;

type SessionSubtreeOutcome = {
  succeededIds: string[];
  failedIds: string[];
};

export const collectSessionSubtreeIds = (
  rootId: string,
  knownDescendantIds: readonly string[],
  includeArchived: boolean,
): string[] => {
  const ids = new Set(knownDescendantIds);
  const descendants = readGlobalSessionLineage().descendantsOf(rootId, includeArchived ? 'all' : 'activeThroughArchived');
  for (const descendant of descendants) ids.add(descendant.id);
  ids.delete(rootId);
  return [...ids];
};

export const resolveSessionSubtreeIds = async (
  rootId: string,
  knownDescendantIds: readonly string[],
  includeArchived: boolean,
): Promise<string[] | null> => (
  await ensureLineageLoaded([rootId]) ? collectSessionSubtreeIds(rootId, areChildSessionsWindowed() ? [] : knownDescendantIds, includeArchived) : null
);

export const collectParentIdDescendantIds = (root: SessionNode): string[] => {
  const ids: string[] = [];
  const visit = (node: SessionNode): void => {
    for (const child of node.children) {
      if (child.session.parentID !== node.session.id) continue;
      ids.push(child.session.id);
      visit(child);
    }
  };
  visit(root);
  return ids;
};

export const buildActiveSessionTreeFromCache = (root: Session): SessionNode => {
  const childrenByParentId = new Map<string, Session[]>();
  for (const session of readGlobalSessionLineage().descendantsOf(root.id, root.time?.archived ? 'all' : 'active')) {
    const parentId = session.parentID;
    if (!parentId) continue;
    const siblings = childrenByParentId.get(parentId) ?? [];
    siblings.push(session);
    childrenByParentId.set(parentId, siblings);
  }
  return buildActiveSessionNode(childrenByParentId, root);
};

export const collectSessionMoveDescendants = (root: Session, knownDescendants: readonly Session[]): Session[] => {
  const descendants = new Map(knownDescendants.map((session) => [session.id, session]));
  for (const descendant of readGlobalSessionLineage().descendantsOf(root.id, 'active')) {
    if (!descendants.has(descendant.id)) descendants.set(descendant.id, descendant);
  }
  descendants.delete(root.id);
  return [...descendants.values()];
};

const failureDescription = (ids: readonly string[], t: Translate): { description: string } | undefined => {
  const error = takeSessionActionFailure(ids);
  return error ? { description: describeSessionActionError(error, t) } : undefined;
};

const reopenClosedSession = (reopenId: string): void => {
  const ui = useSessionUIStore.getState();
  if (ui.currentSessionId !== null) return;
  const session = useGlobalSessionsStore.getState().entityById.get(reopenId);
  if (session) ui.setCurrentSession(reopenId, resolveGlobalSessionDirectory(session));
};

export const undoArchive = async (
  archivedIds: readonly string[],
  reopenId: string | null,
  runtimeKey: string,
  t: Translate,
): Promise<void> => {
  const { restoredIds, failedIds } = await useSessionUIStore.getState()
    .unarchiveSessions([...archivedIds], { expectedRuntimeKey: runtimeKey, undo: true });
  if (failedIds.length > 0) {
    toast.error(t('sessions.sidebar.session.restore.error'), failureDescription(failedIds, t));
  }
  if (reopenId && restoredIds.includes(reopenId) && getRuntimeKey() === runtimeKey) reopenClosedSession(reopenId);
};

type SessionDeleteResult = Awaited<ReturnType<SessionUIState['deleteSessions']>>;

export const deleteSessionsAfterUndo = (
  { ids: requestedIds, message, description, remove }: {
    ids: string[];
    message: string;
    description?: ExternalToast['description'];
    remove: SessionUIState['deleteSessions'];
  },
  t: Translate,
): Promise<SessionDeleteResult | null> => new Promise((resolve, reject) => {
  const awaitingDelete = useSessionsAwaitingDeleteStore.getState().ids;
  const ids = requestedIds.filter((id) => !awaitingDelete.has(id));
  if (ids.length === 0) {
    resolve(null);
    return;
  }
  const runtimeKey = getRuntimeKey();
  const isCurrentRuntime = captureRuntimeInstance();
  const release = holdSessionsForDelete(ids);
  const ui = useSessionUIStore.getState();
  const reopenId = ui.currentSessionId !== null && ids.includes(ui.currentSessionId) ? ui.currentSessionId : null;
  if (reopenId) ui.setCurrentSession(null);
  let settled = false;
  const settle = (): void => {
    settled = true;
    stopWatchingRuntime();
  };
  const cancel = (): void => {
    settle();
    cancelDelete();
    release();
    resolve(null);
  };
  const toastId = toast.success(message, {
    description,
    duration: DELETE_UNDO_WINDOW_MS,
    className: KEEP_TOAST_REACHABLE_CLASS,
    action: {
      label: t('sessions.sidebar.session.delete.undo'),
      onClick: () => {
        if (settled) return;
        cancel();
        if (reopenId) reopenClosedSession(reopenId);
      },
    },
  });
  // external: https://github.com/emilkowalski/sonner/blob/main/src/index.tsx Toast hover pauses expiry, so the undo deadline uses its own timer.
  const cancelDelete = afterDelay(DELETE_UNDO_WINDOW_MS, () => {
    settle();
    toast.dismiss(toastId);
    remove(ids, { expectedRuntimeKey: runtimeKey }).finally(release).then((result) => {
      if (reopenId && result.failedIds.includes(reopenId) && isCurrentRuntime()) reopenClosedSession(reopenId);
      resolve(result);
    }, reject);
  });
  const stopWatchingRuntime = subscribeRuntimeEndpointChanged(() => {
    if (isCurrentRuntime()) return;
    cancel();
    toast.dismiss(toastId);
  });
});

export const archiveUndoToastOptions = (
  archivedIds: readonly string[],
  reopenId: string | null,
  t: Translate,
): ExternalToast => {
  const runtimeKey = getRuntimeKey();
  return {
    action: {
      label: t('sessions.sidebar.session.archive.undo'),
      onClick: () => { void undoArchive(archivedIds, reopenId, runtimeKey, t); },
    },
  };
};

export const runSessionSubtreeAction = async (
  action: SessionSubtreeAction,
  session: Session,
  descendantIds: readonly string[],
  store: SessionSubtreeStore,
  t: Translate,
): Promise<SessionSubtreeOutcome> => {
  const ids = [session.id, ...descendantIds];
  if (action === 'delete') {
    const result = await deleteSessionsAfterUndo({
      ids,
      message: descendantIds.length === 0
        ? t('sessions.sidebar.session.delete.success')
        : t('sessions.sidebar.bulkActions.deletedPlural', { count: ids.length }),
      remove: store.deleteSessions,
    }, t);
    if (!result) return { succeededIds: [], failedIds: [] };
    if (result.failedIds.length > 0) {
      toast.error(t('sessions.sidebar.session.delete.error'), failureDescription(result.failedIds, t));
    }
    return { succeededIds: result.deletedIds, failedIds: result.failedIds };
  }

  const reopenId = useSessionUIStore.getState().currentSessionId === session.id ? session.id : null;
  if (descendantIds.length === 0) {
    if (await store.archiveSession(session.id)) {
      toast.success(t('sessions.sidebar.session.archive.success'), archiveUndoToastOptions([session.id], reopenId, t));
      return { succeededIds: [session.id], failedIds: [] };
    }
    toast.error(t('sessions.sidebar.session.archive.error'), failureDescription([session.id], t));
    return { succeededIds: [], failedIds: [session.id] };
  }

  const { archivedIds, failedIds } = await store.archiveSessions(ids);
  if (archivedIds.length > 0) {
    toast.success(archivedIds.length === 1
      ? t('sessions.sidebar.bulkActions.archivedSingle', { count: archivedIds.length })
      : t('sessions.sidebar.bulkActions.archivedPlural', { count: archivedIds.length }),
    archiveUndoToastOptions(archivedIds, reopenId, t));
  }
  if (failedIds.length > 0) {
    toast.error(failedIds.length === 1
      ? t('sessions.sidebar.bulkActions.failedArchiveSingle', { count: failedIds.length })
      : t('sessions.sidebar.bulkActions.failedArchivePlural', { count: failedIds.length }), failureDescription(failedIds, t));
  }
  return { succeededIds: archivedIds, failedIds };
};
