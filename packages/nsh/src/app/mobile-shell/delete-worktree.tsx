import { effect, signal, untracked } from "nsh";

import { getSessionDirectory } from "@/apps/mobileSessionFields";
import { useI18n } from "@/lib/i18n/useI18n";
import { normalizePath } from "@/lib/pathNormalization";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { checkoutHoldsDirectory } from "@/lib/worktrees/worktreePaths";
import { canDeleteWorktreeBranch, checkUncommittedChanges } from "@/lib/worktrees/worktreeStatus";
import { readSessionsInWorktree, subscribeSessionsInWorktree } from "@/lib/worktrees/worktreeUse";
import { holdChildrenInDirectory } from "@/sync/session-children-window";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSyncRuntime } from "@/sync/sync-runtime-context";
import type { WorktreeMetadata } from "@/types/worktree";

import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { MobileDeleteWorktreeDialog, type MobileDeleteWorktreeDialogProps, type WorktreeRemovalRequest } from "../../ui/mobile-delete-worktree-dialog";
import { removeWorktreeInBackground } from "../shell/worktree-removal";

type Status = NonNullable<MobileDeleteWorktreeDialogProps["worktreeStatus"]>;

// React's MobileDeleteWorktreeDialog checks the worktree, finds its sessions and removes it itself;
// the NSH dialog takes those as props, so the phone shell feeds it here.
export function MobileDeleteWorktreeHost(props: { project: ProjectRef; worktree: WorktreeMetadata; onClose: () => void; testID?: string }) {
  const childStores = useHook(() => useSyncRuntime().childStores);
  const uiT = useHook(() => useI18n().t);
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const status = signal<Status | undefined>(undefined);
  const canDeleteBranch = signal(false);
  const path = () => normalizePath(props.worktree.path) ?? "";
  // React holds the worktree's child sessions while the dialog is open (useHeldChildren); the
  // session choices wait for that hold, so a collapsed child is counted before it is archived.
  const held = signal(false);
  const sessionsVersion = signal(0);
  effect(() => {
    const target = path();
    held.set(false);
    if (!target) return;
    let released = false;
    let release: (() => void) | null = null;
    void holdChildrenInDirectory(target).then((done) => {
      if (released) { done?.(); return; }
      release = done;
      held.set(true);
    }, () => { if (!released) held.set(true); });
    const stop = subscribeSessionsInWorktree(untracked(childStores), () => sessionsVersion.update((count) => count + 1), target);
    return () => {
      released = true;
      release?.();
      stop();
    };
  });

  effect(() => {
    const target = props.worktree.path;
    status.set(undefined);
    if (!target) return;
    let cancelled = false;
    void checkUncommittedChanges([target]).then(({ outcome, unpushedSubmodules, statusByPath }) => {
      if (!cancelled) status.set({ outcome, unpushedSubmodules, remoteName: statusByPath.get(target)?.upstream?.split("/")[0]?.trim() || null });
    });
    return () => { cancelled = true; };
  });

  effect(() => {
    const target = path();
    const projectPath = props.project.path;
    const branch = props.worktree.branch ?? "";
    canDeleteBranch.set(false);
    if (!target) return;
    let cancelled = false;
    void canDeleteWorktreeBranch(projectPath, { path: target, branch }).then((allowed) => {
      if (!cancelled) canDeleteBranch.set(allowed);
    });
    return () => { cancelled = true; };
  });

  const linkedSessionIds = memo(() => {
    sessionsVersion();
    const target = path();
    if (!target) return [];
    const ids = new Set<string>();
    for (const session of activeSessions()) {
      const directory = normalizePath(getSessionDirectory(session));
      if (directory && checkoutHoldsDirectory(target, directory)) ids.add(session.id);
    }
    for (const session of readSessionsInWorktree(childStores(), target)) ids.add(session.id);
    return [...ids];
  });

  const remove = (request: WorktreeRemovalRequest) => removeWorktreeInBackground(request.worktree, [...request.sessionIds], {
    deleteLocalBranch: request.deleteLocalBranch,
    deleteRemoteBranch: request.deleteRemoteBranch,
    keepSessions: request.keepInProject,
    discardChanges: request.discardChanges,
    project: request.project,
    remoteName: request.remoteName,
  }, { childStores, t: uiT });

  return (
    <MobileDeleteWorktreeDialog
      testID={props.testID}
      open
      project={props.project}
      worktree={props.worktree}
      onClose={props.onClose}
      worktreeStatus={held() ? status() : undefined}
      canDeleteBranch={canDeleteBranch()}
      linkedSessionIds={linkedSessionIds()}
      removeWorktreeInBackground={remove}
    />
  );
}
