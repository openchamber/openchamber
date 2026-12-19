import type { I18nKey } from "@/lib/i18n";
import type { ProjectEntry } from "@/lib/api/types";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { leaveFinishedSessions } from "@/lib/sessionTabs";
import { getWorktreeDisplayName, removeProjectWorktree, type ProjectRef } from "@/lib/worktrees/worktreeManager";
import { checkoutHoldsDirectory } from "@/lib/worktrees/worktreePaths";
import { deleteWithoutTeardownToast, isWorktreeTeardownFailure } from "@/lib/worktrees/worktreeRemovalFlow";
import { markWorktreeRemoving } from "@/lib/worktrees/worktreeRemovalState";
import { describeWorktreeKeepError, moveWorktreeSessionsThenRemove } from "@/lib/worktrees/sessionWorktreeMove";
import { archiveWorktreeSessionsThenRemove, readSessionsInWorktree, withSessionsNowInWorktree } from "@/lib/worktrees/worktreeUse";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { ChildStoreManager } from "@/sync/child-store";
import { archiveSession } from "@/sync/session-actions";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";

export const normalizeProjectDirectory = (path: string | null | undefined): string => {
  if (!path) return "";
  const replaced = path.replace(/\\/g, "/");
  if (replaced === "/") return "/";
  return replaced.replace(/\/+$/, "");
};

export const projectRefFor = (
  worktree: WorktreeMetadata,
  projects: readonly ProjectEntry[],
  activeProjectId: string | null,
  currentDirectory: string | null | undefined,
) => {
  const active = activeProjectId ? projects.find((project) => project.id === activeProjectId) ?? null : null;
  const projectDirectory = normalizeProjectDirectory(active?.path ?? currentDirectory);
  const fallbackPath = normalizeProjectDirectory(worktree.projectDirectory) || projectDirectory;
  const match = projects.find((project) => normalizeProjectDirectory(project.path) === fallbackPath) ?? null;
  return { id: match?.id ?? `path:${fallbackPath}`, path: fallbackPath };
};

const currentProjectRefFor = (worktree: WorktreeMetadata) => {
  const { projects, activeProjectId } = useProjectsStore.getState();
  return projectRefFor(worktree, projects, activeProjectId, useDirectoryStore.getState().currentDirectory);
};

type WorktreeRemoval = {
  project?: ProjectRef;
  remoteName?: string;
  deleteLocalBranch: boolean;
  deleteRemoteBranch: boolean;
  skipTeardown: boolean;
  discardChanges: boolean;
};

async function removeSelectedWorktree(worktree: WorktreeMetadata, removal: WorktreeRemoval, toastId: string): Promise<boolean> {
  const projectRef = removal.project ?? currentProjectRefFor(worktree);
  const normalizedWorktreePath = normalizeProjectDirectory(worktree.path);
  const normalizedProjectPath = normalizeProjectDirectory(projectRef.path);
  const apis = getRegisteredRuntimeAPIs();
  try {
    const removedHere = await removeProjectWorktree(projectRef, worktree, {
      deleteRemoteBranch: removal.deleteRemoteBranch,
      deleteLocalBranch: removal.deleteLocalBranch,
      remoteName: removal.remoteName ?? worktree.status?.upstream?.split("/")[0]?.trim(),
      network: apis ? { git: apis.git, sourceControl: apis.sourceControl } : undefined,
      skipTeardown: removal.skipTeardown,
      discardChanges: removal.discardChanges,
    });
    const isInRemovedWorktree = (directory: string): boolean => Boolean(
      normalizedWorktreePath && directory && checkoutHoldsDirectory(normalizedWorktreePath, directory),
    );
    const sessionUI = useSessionUIStore.getState();
    const draft = sessionUI.newSessionDraft;
    if (removedHere && draft?.open && isInRemovedWorktree(normalizeProjectDirectory(draft.directoryOverride)) && normalizedProjectPath) {
      sessionUI.setDraftBootstrapPendingDirectory(null);
      sessionUI.setNewSessionDraftTarget({ projectId: projectRef.id, directoryOverride: normalizedProjectPath }, { force: true });
    }
    if (removedHere && isInRemovedWorktree(normalizeProjectDirectory(useDirectoryStore.getState().currentDirectory)) && normalizedProjectPath) {
      useDirectoryStore.getState().setDirectory(normalizedProjectPath, { showOverlay: false });
    }
    return true;
  } catch (error) {
    if (error instanceof Error && isWorktreeTeardownFailure(error)) throw error;
    toast.error(t("sessions.sidebar.sessionDialogs.worktree.errorRemoveTitle"), {
      id: toastId,
      description: error instanceof Error ? error.message : t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
    });
    return false;
  }
}

async function archiveSessionsForRemoval(ids: string[]): Promise<{ archivedIds: string[]; failedIds: string[] }> {
  if (ids.length === 1) {
    const success = await archiveSession(ids[0]);
    return success ? { archivedIds: ids, failedIds: [] } : { archivedIds: [], failedIds: ids };
  }
  return useSessionUIStore.getState().archiveSessions(ids);
}

export type WorktreeRemovalOptions = {
  deleteLocalBranch: boolean;
  deleteRemoteBranch: boolean;
  keepSessions: boolean;
  discardChanges: boolean;
  project?: ProjectRef;
  remoteName?: string;
};

export type WorktreeRemovalEnv = {
  childStores: () => ChildStoreManager;
  t: () => (key: I18nKey) => string;
};

/** Removes a worktree with a progress toast: its sessions are archived, or moved to the project when kept, and a teardown failure offers removal without teardown. Resolves whether the worktree was removed. */
export function removeWorktreeInBackground(
  worktree: WorktreeMetadata,
  sessionIds: string[],
  options: WorktreeRemovalOptions,
  env: WorktreeRemovalEnv,
): Promise<boolean> {
  const projectRef = () => options.project ?? currentProjectRefFor(worktree);
  const removedToast = (toastId: string) => {
    toast.success(options.deleteRemoteBranch
      ? t("sessions.sidebar.sessionDialogs.worktree.removedWithRemote")
      : t("sessions.sidebar.sessionDialogs.worktree.removed"), {
      id: toastId,
      description: getWorktreeDisplayName(worktree),
    });
  };
  const run = async (skipTeardown: boolean, attemptSessionIds: string[]): Promise<boolean> => {
    const toastId = toast.loading(t("sessions.sidebar.sessionDialogs.worktree.removingTitle", { name: getWorktreeDisplayName(worktree) }));
    const removalState = markWorktreeRemoving(worktree.path);
    const removal: WorktreeRemoval = {
      deleteLocalBranch: options.deleteLocalBranch,
      deleteRemoteBranch: options.deleteRemoteBranch,
      skipTeardown,
      discardChanges: options.discardChanges,
      project: options.project,
      remoteName: options.remoteName,
    };
    try {
      if (options.keepSessions) {
        const readSessions = () => readSessionsInWorktree(env.childStores(), worktree.path);
        const keptIds = readSessions().map((session) => session.id);
        const kept = await moveWorktreeSessionsThenRemove({
          worktreePath: worktree.path,
          projectDirectory: projectRef().path,
          readSessions,
          removeWorktree: () => removeSelectedWorktree(worktree, removal, toastId),
        });
        if (!kept.removed) return false;
        if (removalState.isCurrent()) leaveFinishedSessions(keptIds, { projectId: projectRef().id });
        removedToast(toastId);
        return true;
      }
      const result = await archiveWorktreeSessionsThenRemove(worktree.path, {
        sessionIds: attemptSessionIds,
        removeWorktree: () => removeSelectedWorktree(worktree, removal, toastId),
        restoreSessions: (ids) => useSessionUIStore.getState().unarchiveSessions(ids, { undo: true }),
        archiveSessions: archiveSessionsForRemoval,
      });
      if (!result.removed) return false;
      if (removalState.isCurrent()) leaveFinishedSessions(attemptSessionIds, { projectId: projectRef().id });
      removedToast(toastId);
      const { failedIds } = result.archive;
      if (failedIds.length > 0) {
        toast.error(failedIds.length === 1
          ? t("sessions.sidebar.bulkActions.failedArchiveSingle", { count: failedIds.length })
          : t("sessions.sidebar.bulkActions.failedArchivePlural", { count: failedIds.length }), {
          description: t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
        });
      }
      return true;
    } catch (error) {
      toast.error(t("sessions.sidebar.sessionDialogs.worktree.errorRemoveTitle"), {
        id: toastId,
        description: error instanceof Error
          ? describeWorktreeKeepError(error, env.t()) ?? error.message
          : t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
        ...(error instanceof Error
          ? deleteWithoutTeardownToast(error, t("sessions.sidebar.sessionDialogs.worktree.deleteWithoutTeardown"), () => {
            void run(true, withSessionsNowInWorktree(attemptSessionIds, worktree.path));
          }, removalState.isCurrent)
          : undefined),
      });
      return false;
    } finally {
      removalState.clear();
    }
  };
  return run(false, sessionIds);
}
