import { signal } from "nsh";

import { toast } from "@/components/ui";
import type { GitWorktreeArchive } from "@/lib/api/types";
import { archivedWorktreeLabel, deleteArchivedWorktree, restoreArchivedWorktree } from "@/lib/worktrees/worktreeArchive";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";

import { t } from "../../lib/i18n";
import { useConfirmRequest } from "../../ui/confirm-dialog";

const messageOf = (error: Error | string) => (error instanceof Error ? error.message : error);

export function worktreeArchiveActions(testID?: string) {
  const { confirm, renderDialog } = useConfirmRequest({ get cancel() { return t("dialog.common.actions.cancel"); } }, testID);
  const busyIds = signal<ReadonlySet<string>>(new Set());
  const track = async (id: string, work: () => Promise<void>) => {
    busyIds.update((current) => new Set(current).add(id));
    try {
      await work();
    } finally {
      busyIds.update((current) => new Set([...current].filter((entry) => entry !== id)));
    }
  };
  const restore = (project: ProjectRef, archive: GitWorktreeArchive) => track(archive.id, async () => {
    try {
      const result = await restoreArchivedWorktree({ project, archive });
      if (result.outcome === "cancelled") return;
      if (result.conflicts) {
        toast.warning(t("sessions.archive.worktree.restoredWithConflicts"), { description: t("sessions.archive.worktree.restoredWithConflictsDescription") });
      } else {
        toast.success(t("sessions.archive.worktree.restored"), { description: archivedWorktreeLabel(archive) });
      }
      if (result.sessionsFailed > 0) {
        toast.warning(t("sessions.archive.worktree.sessionsNotRestored"), { description: t("sessions.archive.worktree.sessionsNotRestoredDescription") });
      }
    } catch (error) {
      toast.error(t("sessions.archive.worktree.restoreFailed"), { description: messageOf(error instanceof Error ? error : String(error)) });
    }
  });
  const remove = async (project: ProjectRef, archive: GitWorktreeArchive) => {
    const label = archivedWorktreeLabel(archive);
    const agreed = await confirm({
      title: t("sessions.archive.worktree.deleteTitle", { label }),
      message: t("sessions.archive.worktree.deleteMessage"),
      action: t("sessions.archive.worktree.deleteAction"),
      destructive: true,
    });
    if (!agreed) return;
    await track(archive.id, async () => {
      try {
        await deleteArchivedWorktree({ project, archive });
        toast.success(t("sessions.archive.worktree.deleted"), { description: label });
      } catch (error) {
        toast.error(t("sessions.archive.worktree.deleteFailed"), { description: messageOf(error instanceof Error ? error : String(error)) });
      }
    });
  };
  return { restore, remove, busyIds, renderDialog };
}
