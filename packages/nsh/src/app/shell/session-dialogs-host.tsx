import { effect, signal, untracked } from "nsh";

import { useDeviceInfo } from "@/lib/device";
import { useI18n } from "@/lib/i18n/useI18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { sessionEvents } from "@/lib/sessionEvents";
import { formatPathForDisplay } from "@/lib/utils";
import {
  canDeleteWorktreeBranch,
  canDeleteWorktreeWithoutConfirm,
  checkUncommittedChanges,
  type UncommittedChangesCheck,
} from "@/lib/worktrees/worktreeStatus";
import { readSessionsInWorktree, subscribeSessionsInWorktree } from "@/lib/worktrees/worktreeUse";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { deleteSession } from "@/sync/session-actions";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSyncRuntime } from "@/sync/sync-runtime-context";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../../lib/i18n";
import { memo, select, snapshot, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { SessionDialogs, type SessionDeleteConfirmation } from "../../ui/session-dialogs";
import { toast } from "../../ui/toast";
import { normalizeProjectDirectory, projectRefFor, removeWorktreeInBackground as removeInBackground, type WorktreeRemovalOptions } from "./worktree-removal";

type DeleteRequest = Parameters<Parameters<typeof sessionEvents.onDeleteRequest>[0]>[0];

type DeleteDialogState = {
  sessions: Session[];
  dateLabel?: string;
  mode: "session" | "worktree";
  worktree?: WorktreeMetadata | null;
};

type Summary = { session: Session; metadata: WorktreeMetadata };

type CheckState = UncommittedChangesCheck["outcome"] | "checking";

type BranchTarget = { path: string; branch: string; projectDirectory: string };

const sameBranchTarget = (a: BranchTarget | null, b: BranchTarget | null) =>
  a === b || (a !== null && b !== null && a.path === b.path && a.branch === b.branch && a.projectDirectory === b.projectDirectory);

const hasRemote = (metadata: WorktreeMetadata) => Boolean(metadata.status?.upstream?.split("/")[0]?.trim());

const deletedSummary = (deletedIds: string[], failedIds: string[], dateLabel: string | undefined) => {
  const description = failedIds.length > 0
    ? failedIds.length === 1
      ? t("sessions.sidebar.dialogs.deleteResult.singleFailedToDelete", { count: failedIds.length })
      : t("sessions.sidebar.dialogs.deleteResult.manyFailedToDelete", { count: failedIds.length })
    : dateLabel
      ? t("sessions.sidebar.dialogs.deleteResult.removedFromDate", { dateLabel })
      : undefined;
  const title = deletedIds.length === 1
    ? t("sessions.sidebar.bulkActions.deletedSingle", { count: deletedIds.length })
    : t("sessions.sidebar.bulkActions.deletedPlural", { count: deletedIds.length });
  return { title, description };
};

const toastFailedDeletes = (failedIds: string[]) => {
  toast.error(failedIds.length === 1
    ? t("sessions.sidebar.bulkActions.failedDeleteSingle", { count: failedIds.length })
    : t("sessions.sidebar.bulkActions.failedDeletePlural", { count: failedIds.length }), {
    description: t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
  });
};

const okAction = () => ({ label: t("sessions.sidebar.sessionDialogs.ok"), onClick: () => {} });

const deleteOne = (session: Session): Promise<boolean> => deleteSession(session.id, {
  remove: (id) => opencodeClient.deleteSession(id, session.directory || undefined),
});

async function deleteMany(sessions: readonly Session[]): Promise<{ deletedIds: string[]; failedIds: string[] }> {
  const deleted = await Promise.all(sessions.map(deleteOne));
  return {
    deletedIds: sessions.filter((_, index) => deleted[index]).map((session) => session.id),
    failedIds: sessions.filter((_, index) => !deleted[index]).map((session) => session.id),
  };
}

async function deleteSessionsWithoutDialog(payload: { sessions: Session[]; dateLabel?: string }): Promise<void> {
  if (payload.sessions.length === 0) return;
  if (payload.sessions.length === 1) {
    const success = await deleteOne(payload.sessions[0]);
    if (success) toast.success(t("sessions.sidebar.session.delete.success"));
    else toast.error(t("sessions.sidebar.session.delete.error"));
    return;
  }
  const { deletedIds, failedIds } = await deleteMany(payload.sessions);
  if (deletedIds.length > 0) {
    const { title, description } = deletedSummary(deletedIds, failedIds, payload.dateLabel);
    toast.success(title, { description });
  }
  if (failedIds.length > 0) toastFailedDeletes(failedIds);
}

async function deleteSessionsFromDialog(sessions: readonly Session[], dateLabel: string | undefined): Promise<boolean> {
  if (sessions.length === 1) {
    const success = await deleteOne(sessions[0]);
    if (!success) {
      toast.error(t("sessions.sidebar.session.delete.error"));
      return false;
    }
    toast.success(t("sessions.sidebar.session.delete.success"), { action: okAction() });
    return true;
  }
  const { deletedIds, failedIds } = await deleteMany(sessions);
  if (deletedIds.length > 0) {
    const { title, description } = deletedSummary(deletedIds, failedIds, dateLabel);
    toast.success(title, { description, action: okAction() });
  }
  if (failedIds.length > 0) {
    toastFailedDeletes(failedIds);
    if (deletedIds.length === 0) return false;
  }
  return true;
}

export function SessionDialogsHost(props: { testID?: string }) {
  const childStores = useHook(() => useSyncRuntime().childStores);
  const uiT = useHook(() => useI18n().t);
  const useMobileOverlay = useHook(() => {
    const { isMobile, isTablet, hasTouchInput } = useDeviceInfo();
    return isMobile || isTablet || hasTouchInput;
  });
  const showDeletionDialog = select(useUIStore, (state) => state.showDeletionDialog);
  const homeDirectory = select(useDirectoryStore, (state) => state.homeDirectory);

  const deleteDialog = signal<DeleteDialogState | null>(null);
  const summaries = signal<Summary[]>([]);
  const uncommittedCheck = signal<CheckState>("checking");
  const unpushedSubmodules = signal<readonly string[]>([]);
  const canDeleteBranch = signal(false);
  const keepSessionCount = signal(0);

  const isWorktreeDelete = () => deleteDialog()?.mode === "worktree";
  const targetWorktree = () => deleteDialog()?.worktree ?? summaries()[0]?.metadata ?? null;

  const branchTarget = memo((): BranchTarget | null => {
    const dialog = deleteDialog();
    if (dialog?.mode !== "worktree") return null;
    const worktree = dialog.worktree ?? summaries()[0]?.metadata ?? null;
    if (!worktree?.path) return null;
    const { projects, activeProjectId } = track(useProjectsStore);
    const projectDirectory = projectRefFor(worktree, projects, activeProjectId, track(useDirectoryStore).currentDirectory).path;
    if (!projectDirectory) return null;
    return { path: worktree.path, branch: worktree.branch ?? "", projectDirectory };
  }, sameBranchTarget);

  effect(() => {
    const target = branchTarget();
    canDeleteBranch.set(false);
    if (!target) return;
    let cancelled = false;
    void canDeleteWorktreeBranch(target.projectDirectory, { path: target.path, branch: target.branch })
      .then((allowed) => { if (!cancelled) canDeleteBranch.set(allowed); });
    return () => { cancelled = true; };
  });

  const canRemoveRemoteBranches = () => {
    if (!canDeleteBranch()) return false;
    const worktree = deleteDialog()?.worktree;
    if (worktree && typeof worktree.branch === "string" && worktree.branch.trim().length > 0) return hasRemote(worktree);
    const list = summaries();
    return list.length > 0 && list.every(({ metadata }) => (
      typeof metadata.branch === "string" && metadata.branch.trim().length > 0 && hasRemote(metadata)
    ));
  };

  const keepCandidatePath = memo(() => isWorktreeDelete() ? targetWorktree()?.path || null : null);
  effect(() => {
    const path = keepCandidatePath();
    const stores = childStores();
    if (!path) {
      keepSessionCount.set(0);
      return;
    }
    const read = () => keepSessionCount.set(readSessionsInWorktree(stores, path).length);
    untracked(read);
    return subscribeSessionsInWorktree(stores, read, path);
  });

  const dialogSessions = memo(() => deleteDialog()?.sessions ?? null);
  const dialogWorktreePath = memo(() => deleteDialog()?.worktree?.path);
  effect(() => {
    const sessions = dialogSessions();
    const worktreePath = dialogWorktreePath();
    let cancelled = false;
    untracked(() => {
      if (!sessions) {
        summaries.set([]);
        uncommittedCheck.set("checking");
        unpushedSubmodules.set([]);
        return;
      }
      const { getWorktreeMetadata } = useSessionUIStore.getState();
      const next = sessions
        .map((session) => {
          const metadata = getWorktreeMetadata(session.id);
          return metadata ? { session, metadata } : null;
        })
        .filter((entry): entry is Summary => Boolean(entry));
      summaries.set(next);
      uncommittedCheck.set("checking");
      unpushedSubmodules.set([]);
      const pathByKey = new Map<string, string>();
      for (const path of [worktreePath, ...next.map(({ metadata }) => metadata.path)]) {
        if (path) pathByKey.set(normalizeProjectDirectory(path), path);
      }
      if (pathByKey.size === 0) {
        uncommittedCheck.set("clean");
        return;
      }
      void checkUncommittedChanges(pathByKey.values()).then((check) => {
        if (cancelled) return;
        const statusFor = (path: string) => {
          const checkedPath = pathByKey.get(normalizeProjectDirectory(path));
          return checkedPath ? check.statusByPath.get(checkedPath) : undefined;
        };
        uncommittedCheck.set(check.outcome);
        unpushedSubmodules.set(check.unpushedSubmodules);
        deleteDialog.update((prev) => {
          if (!prev?.worktree?.path) return prev;
          const nextStatus = statusFor(prev.worktree.path);
          if (!nextStatus) return prev;
          const prevStatus = prev.worktree.status;
          if (
            prevStatus?.isDirty === nextStatus.isDirty
            && prevStatus?.ahead === nextStatus.ahead
            && prevStatus?.behind === nextStatus.behind
            && prevStatus?.upstream === nextStatus.upstream
          ) return prev;
          return { ...prev, worktree: { ...prev.worktree, status: nextStatus } };
        });
        summaries.update((prev) => prev.map((entry) => {
          const nextStatus = statusFor(entry.metadata.path);
          return nextStatus ? { session: entry.session, metadata: { ...entry.metadata, status: nextStatus } } : entry;
        }));
      });
    });
    return () => { cancelled = true; };
  });

  const openDeleteDialog = (payload: DeleteRequest) => {
    deleteDialog.set({
      sessions: payload.sessions,
      dateLabel: payload.dateLabel,
      mode: payload.mode ?? "session",
      worktree: payload.worktree ?? null,
    });
  };

  const closeDeleteDialog = () => {
    deleteDialog.set(null);
    summaries.set([]);
    uncommittedCheck.set("checking");
    unpushedSubmodules.set([]);
  };

  const removalEnv = { childStores, t: uiT };
  const removeWorktreeInBackground = (worktree: WorktreeMetadata, sessionIds: string[], options: WorktreeRemovalOptions) =>
    removeInBackground(worktree, sessionIds, options, removalEnv);

  const quickDeletePaths = new Set<string>();
  const deleteWorktreeWithoutDialogIfSafe = async (worktree: WorktreeMetadata, sessions: Session[]): Promise<void> => {
    const pathKey = normalizeProjectDirectory(worktree.path);
    if (quickDeletePaths.has(pathKey)) return;
    quickDeletePaths.add(pathKey);
    try {
      const check = await checkUncommittedChanges([worktree.path]);
      if (check.outcome !== "clean" || check.unpushedSubmodules.length > 0 || !canDeleteWorktreeWithoutConfirm(check.statusByPath.get(worktree.path))) {
        openDeleteDialog({ sessions, mode: "worktree", worktree });
        return;
      }
      await removeWorktreeInBackground(worktree, sessions.map((session) => session.id), {
        deleteLocalBranch: true,
        deleteRemoteBranch: false,
        keepSessions: false,
        discardChanges: false,
      });
    } finally {
      quickDeletePaths.delete(pathKey);
    }
  };

  effect(() => sessionEvents.onDeleteRequest((payload) => {
    if (!snapshot(useUIStore).showDeletionDialog && (payload.mode ?? "session") === "session") {
      void deleteSessionsWithoutDialog(payload);
      return;
    }
    if (payload.mode === "worktree" && payload.skipDialogIfSafe && payload.worktree) {
      void deleteWorktreeWithoutDialogIfSafe(payload.worktree, payload.sessions);
      return;
    }
    openDeleteDialog(payload);
  }));

  const confirmDelete = async (confirmation: SessionDeleteConfirmation): Promise<boolean> => {
    if (confirmation.mode === "worktree") {
      void removeWorktreeInBackground(confirmation.worktree, confirmation.sessionIds, {
        deleteLocalBranch: confirmation.deleteLocalBranch,
        deleteRemoteBranch: confirmation.deleteRemoteBranch,
        keepSessions: confirmation.keepSessions,
        discardChanges: confirmation.discardChanges,
      });
      return true;
    }
    const ids = new Set(confirmation.sessionIds);
    return deleteSessionsFromDialog((untracked(deleteDialog)?.sessions ?? []).filter((session) => ids.has(session.id)), confirmation.dateLabel);
  };

  const worktreeDisplayPath = () => {
    const worktree = targetWorktree();
    return worktree ? formatPathForDisplay(worktree.path, homeDirectory()) : undefined;
  };

  return (
    <SessionDialogs
      testID={props.testID}
      deleteDialog={deleteDialog()}
      onCloseDeleteDialog={closeDeleteDialog}
      onConfirmDelete={confirmDelete}
      deleteDialogSummaries={summaries()}
      worktreeDisplayPath={worktreeDisplayPath()}
      uncommittedCheck={uncommittedCheck()}
      unpushedSubmodules={unpushedSubmodules()}
      canDeleteBranch={canDeleteBranch()}
      canRemoveRemoteBranches={canRemoveRemoteBranches()}
      keepSessionCount={keepSessionCount()}
      showDeletionDialog={showDeletionDialog()}
      setShowDeletionDialog={(show) => snapshot(useUIStore).setShowDeletionDialog(show)}
      useMobileOverlay={useMobileOverlay()}
    />
  );
}
