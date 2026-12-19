import * as React from "react";

import { useProjectWorktrees } from "@/components/sections/openchamber/useProjectWorktrees";
import { useDeviceInfo } from "@/lib/device";
import { canArchiveWorktrees, checkIsGitRepository } from "@/lib/gitApi";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { sessionEvents } from "@/lib/sessionEvents";
import { formatPathForDisplay } from "@/lib/utils";
import { archivedWorktreeLabel, useProjectWorktreeArchives } from "@/lib/worktrees/worktreeArchive";
import { listProjectWorktrees, type ProjectRef } from "@/lib/worktrees/worktreeManager";
import { sessionsInWorktree } from "@/lib/worktrees/worktreeUse";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";

import { useHook } from "../../state/hooks/use-hook";
import { WorktreeSectionContent } from "../../ui/worktree-section-content";
import { worktreeArchiveActions } from "./archive-actions";

export function sessionsDeletedWithWorktree(worktree: WorktreeMetadata): Session[] {
  const { activeSessions, archivedSessions } = useGlobalSessionsStore.getState();
  const { getWorktreeMetadata } = useSessionUIStore.getState();
  const path = normalizePath(worktree.path);
  const found = new Map(sessionsInWorktree(activeSessions, worktree.path).map((session) => [session.id, session]));
  for (const session of activeSessions) {
    if (path && normalizePath(getWorktreeMetadata(session.id)?.path) === path) found.set(session.id, session);
  }
  const known = [...activeSessions, ...archivedSessions];
  for (let size = -1; size !== found.size;) {
    size = found.size;
    for (const session of known) if (session.parentID && found.has(session.parentID)) found.set(session.id, session);
  }
  return [...found.values()];
}

function useProjectWorktreesPage({ id, path }: ProjectRef) {
  const project = React.useMemo(() => ({ id, path }), [id, path]);
  const [isGitRepository, setIsGitRepository] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    setIsGitRepository(null);
    void checkIsGitRepository(path).then((result) => { if (!cancelled) setIsGitRepository(result); }, () => undefined);
    return () => { cancelled = true; };
  }, [path]);
  const sessionsKey = useGlobalSessionsStore((state) => state.activeSessions.map((session) => session.id).join(","));
  const { availableWorktrees, isLoadingWorktrees } = useProjectWorktrees(project, isGitRepository, sessionsKey, listProjectWorktrees);
  const { archives } = useProjectWorktreeArchives(canArchiveWorktrees() && isGitRepository ? path : null);
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  return { isGitRepository, worktrees: availableWorktrees, isLoadingWorktrees, archives, homeDirectory, deviceInfo: useDeviceInfo() };
}

export function ProjectWorktreesSection(props: { project: ProjectRef; testID?: string }) {
  const page = useHook(() => useProjectWorktreesPage(props.project));
  const actions = worktreeArchiveActions(props.testID ? `${props.testID}-confirm` : undefined);
  return (
    <WorktreeSectionContent
      testID={props.testID}
      projectRef={props.project}
      deviceInfo={page().deviceInfo}
      isGitRepository={page().isGitRepository}
      worktrees={page().worktrees}
      isLoadingWorktrees={page().isLoadingWorktrees}
      formatPathForDisplay={(path) => formatPathForDisplay(path, page().homeDirectory)}
      onDeleteWorktree={(worktree) => sessionEvents.requestDelete({ sessions: sessionsDeletedWithWorktree(worktree), mode: "worktree", worktree })}
      archives={page().archives}
      archivedWorktreeLabel={archivedWorktreeLabel}
      archiveBusyIds={actions.busyIds()}
      onRestoreArchive={(project, archive) => { void actions.restore(project, archive); }}
      onDeleteArchive={(project, archive) => { void actions.remove(project, archive); }}
      archiveDialog={actions.renderDialog()}
    />
  );
}
