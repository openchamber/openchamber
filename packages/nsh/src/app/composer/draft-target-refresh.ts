import { effect, untracked, type Accessor } from "nsh";

import { useGitStore } from "@/stores/useGitStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { DraftTarget } from "../draft/draft-target";
import { refreshWorktreeTopology } from "../worktrees/worktree-topology";

const THROTTLE_MS = 2_000;

const draftTakesWorktrees = () => {
  const { pendingWorktreeRequestId, bootstrapPendingDirectory } = useSessionUIStore.getState().newSessionDraft;
  return !pendingWorktreeRequestId && !bootstrapPendingDirectory;
};

export function draftTargetRefresh(target: Accessor<DraftTarget>, draftOpen: Accessor<boolean>, onRefresh: () => void): () => void {
  let refreshed = { path: "", at: 0 };
  const refresh = () => {
    const { selectedProject: project, selectedProjectPath: path } = untracked(target);
    if (!untracked(draftOpen) || !project || project.kind === "chat" || !path) return;
    if (!draftTakesWorktrees()) return;
    if (useGitStore.getState().directories.get(path)?.isGitRepo === false) return;
    const now = Date.now();
    if (refreshed.path === path && now - refreshed.at < THROTTLE_MS) return;
    refreshed = { path, at: now };
    onRefresh();
    void refreshWorktreeTopology({ id: project.id, path: project.path }, draftTakesWorktrees).catch(() => undefined);
  };
  effect(() => {
    if (!draftOpen()) return;
    const whenVisible = () => {
      if (document.visibilityState !== "hidden") refresh();
    };
    document.addEventListener("visibilitychange", whenVisible);
    window.addEventListener("focus", whenVisible);
    return () => {
      document.removeEventListener("visibilitychange", whenVisible);
      window.removeEventListener("focus", whenVisible);
    };
  });
  return refresh;
}
