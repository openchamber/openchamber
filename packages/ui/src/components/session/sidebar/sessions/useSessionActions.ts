import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { streamPerfMark } from '@/stores/utils/streamDebug';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { DeleteSessionConfirmState } from '../shell/ConfirmDialogs';
import { collectSessionSubtreeIds, resolveSessionSubtreeIds, runSessionSubtreeAction } from './sessionSubtreeActions';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import { describeSessionActionError } from './sessionActionError';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

type DeleteSessionSource = {
  archivedBucket?: boolean;
  hardDelete?: boolean;
  skipConfirm?: boolean;
};

const removesForGood = (session: Session, source: DeleteSessionSource | undefined): boolean => (
  source?.hardDelete === true || (source?.archivedBucket === true && Boolean(session.time?.archived))
);

type Args = {
  mobileVariant: boolean;
  allowReselect: boolean;
  onSessionSelected?: (sessionId: string) => void;
  descendantIds: readonly string[];
  showDeletionDialog: boolean;
  setDeleteSessionConfirm: (value: DeleteSessionConfirmState) => void;
  deleteSessionConfirm: DeleteSessionConfirmState;
  setEditingId: (id: string | null) => void;
  setEditingRowKey: (key: string | null) => void;
  editingSessionId: string;
  editingOccurrenceKey: string;
  setEditTitle: (value: string) => void;
  editingId: string | null;
  editTitle: string;
};

export const useSessionActions = (args: Args) => {
  const { t } = useI18n();
  const vscodeApi = React.useContext(RuntimeAPIContext)?.vscode;
  const editingIdRef = React.useRef(args.editingId);
  const editTitleRef = React.useRef(args.editTitle);
  const deleteSessionConfirmRef = React.useRef(args.deleteSessionConfirm);
  editingIdRef.current = args.editingId;
  editTitleRef.current = args.editTitle;
  deleteSessionConfirmRef.current = args.deleteSessionConfirm;

  const setSessionSwitcherOpen = useUIStore((state) => state.setSessionSwitcherOpen);
  const setCurrentSession = useSessionUIStore((state) => state.setCurrentSession);
  const updateSessionTitle = useSessionUIStore((state) => state.updateSessionTitle);
  const deleteSession = useSessionUIStore((state) => state.deleteSession);
  const deleteSessions = useSessionUIStore((state) => state.deleteSessions);
  const archiveSession = useSessionUIStore((state) => state.archiveSession);
  const archiveSessions = useSessionUIStore((state) => state.archiveSessions);
  const unarchiveSession = useSessionUIStore((state) => state.unarchiveSession);

  const {
    mobileVariant,
    allowReselect,
    onSessionSelected,
    descendantIds,
    showDeletionDialog,
    setDeleteSessionConfirm,
    setEditingId,
    setEditingRowKey,
    editingSessionId,
    editingOccurrenceKey,
    setEditTitle,
  } = args;

  const handleSessionSelect = React.useCallback(
    (sessionId: string, sessionDirectory?: string | null) => {
      streamPerfMark('navigation.session_select');
      if (vscodeApi && sidebarOpensVSCodeSessionTabs()) {
        const title = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title;
        void vscodeApi.executeCommand('openchamber.openSessionInEditor', sessionId, title);
        return;
      }
      guardGuestPageLeave(() => {
        useUIStore.getState().closeMainSurfaces();
        if (mobileVariant) {
          setSessionSwitcherOpen(false);
        }

        if (sessionId === useSessionUIStore.getState().currentSessionId) {
          if (allowReselect) {
            onSessionSelected?.(sessionId);
          }
          return;
        }
        streamPerfMark('navigation.session_state_set');
        setCurrentSession(sessionId, sessionDirectory ?? null);
        onSessionSelected?.(sessionId);
      });
    },
    [allowReselect, mobileVariant, onSessionSelected, setCurrentSession, setSessionSwitcherOpen, vscodeApi],
  );

  const handleSessionDoubleClick = React.useCallback((sessionId: string, sessionTitle: string) => {
    setEditingId(sessionId);
    setEditingRowKey(editingOccurrenceKey);
    setEditTitle(sessionTitle);
  }, [editingOccurrenceKey, setEditTitle, setEditingId, setEditingRowKey]);

  const handleSaveEdit = React.useCallback(async (titleOverride?: string) => {
    const editingId = editingIdRef.current;
    if (!editingId) return;
    const trimmed = (titleOverride ?? editTitleRef.current).trim();
    editingIdRef.current = null;
    setEditingId(null);
    setEditingRowKey(null);
    setEditTitle('');
    if (!trimmed) return;
    try {
      await updateSessionTitle(editingSessionId, trimmed);
    } catch (error) {
      console.error('[session-actions] rename failed', error);
      toast.error(t('sessions.sidebar.session.rename.error', {
        detail: describeSessionActionError(error instanceof Error ? error : new Error(String(error)), t),
      }));
    }
  }, [editingSessionId, setEditTitle, setEditingId, setEditingRowKey, t, updateSessionTitle]);

  const handleCancelEdit = React.useCallback(() => {
    setEditingId(null);
    setEditingRowKey(null);
    setEditTitle('');
  }, [setEditTitle, setEditingId, setEditingRowKey]);

  const executeDeleteSession = React.useCallback(
    async (
      session: Session,
      source?: DeleteSessionSource,
      precomputed?: { descendantIds: string[] },
    ) => {
      const shouldHardDelete = removesForGood(session, source);
      const effectiveDescendantIds = precomputed?.descendantIds
        ?? descendantIds;
      await runSessionSubtreeAction(
        shouldHardDelete ? 'delete' : 'archive',
        session,
        effectiveDescendantIds,
        { archiveSession, archiveSessions, deleteSession, deleteSessions },
        t,
      );
    },
    [archiveSession, archiveSessions, deleteSession, deleteSessions, descendantIds, t],
  );

  const handleDeleteSession = React.useCallback(
    (session: Session, source?: DeleteSessionSource) => {
      const shouldHardDelete = removesForGood(session, source);
      if (areChildSessionsWindowed()) {
        void resolveSessionSubtreeIds(session.id, descendantIds, shouldHardDelete).then((resolved) => {
          if (!resolved) toast.error(shouldHardDelete ? t('sessions.sidebar.session.delete.error') : t('sessions.sidebar.session.archive.error'));
          else if (!showDeletionDialog || source?.skipConfirm === true) void executeDeleteSession(session, source, { descendantIds: resolved });
          else setDeleteSessionConfirm({ session, descendantIds: resolved, archivedBucket: shouldHardDelete });
        });
        return;
      }
      const effectiveDescendantIds = collectSessionSubtreeIds(session.id, descendantIds, shouldHardDelete);
      if (!showDeletionDialog || source?.skipConfirm === true) {
        void executeDeleteSession(session, source, { descendantIds: effectiveDescendantIds });
        return;
      }
      setDeleteSessionConfirm({
        session,
        descendantIds: effectiveDescendantIds,
        archivedBucket: shouldHardDelete,
      });
    },
    [descendantIds, executeDeleteSession, setDeleteSessionConfirm, showDeletionDialog, t],
  );

  const confirmDeleteSession = React.useCallback(async () => {
    const deleteSessionConfirm = deleteSessionConfirmRef.current;
    if (!deleteSessionConfirm) return;
    const { session, archivedBucket, descendantIds } = deleteSessionConfirm;
    setDeleteSessionConfirm(null);
    await executeDeleteSession(session, { hardDelete: archivedBucket }, { descendantIds });
  }, [executeDeleteSession, setDeleteSessionConfirm]);

  const handleRestoreSession = React.useCallback(
    async (session: Session) => {
      const isCurrent = captureRuntimeInstance();
      const success = await unarchiveSession(session.id);
      if (!isCurrent()) return;
      if (success) toast.success(t('sessions.sidebar.session.restore.success'));
      else toast.error(t('sessions.sidebar.session.restore.error'));
    },
    [t, unarchiveSession],
  );

  return React.useMemo(() => ({
    handleSessionSelect,
    handleSessionDoubleClick,
    handleSaveEdit,
    handleCancelEdit,
    handleDeleteSession,
    handleRestoreSession,
    confirmDeleteSession,
  }), [handleCancelEdit, handleDeleteSession,
    handleRestoreSession, handleSaveEdit, handleSessionDoubleClick, handleSessionSelect,
    confirmDeleteSession]);
};
