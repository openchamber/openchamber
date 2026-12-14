import type { WorktreeBranchDisplayProps } from "./worktree-branch-display";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<WorktreeBranchDisplayProps, "currentBranch" | "showEditButton">;
  editing?: boolean;
  rename?: "save" | "pending";
};

export const worktreeBranchDisplayLocale = "ar";

export const worktreeBranchDisplayStates: readonly State[] = [
  { id: "worktree-branch-display-base", width: 360, direction: "ltr", props: { currentBranch: "feature/quotes" }, rename: "save" },
  { id: "worktree-branch-display-locked", width: 360, direction: "ltr", props: { currentBranch: "main" } },
  { id: "worktree-branch-display-hidden", width: 360, direction: "ltr", props: { currentBranch: "release", showEditButton: false }, rename: "save" },
  { id: "worktree-branch-display-detached", width: 360, direction: "rtl", props: { currentBranch: null }, rename: "save" },
  { id: "worktree-branch-display-narrow", width: 156, direction: "ltr", props: { currentBranch: "feature/configuration/worktree-branch-name-with-a-long-description" }, rename: "save" },
  { id: "worktree-branch-display-rtl", width: 360, direction: "rtl", props: { currentBranch: "ميزة/تحديث-إعدادات-مساحات-العمل-المشتركة" }, rename: "save" },
  { id: "worktree-branch-display-editing", width: 360, direction: "ltr", props: { currentBranch: "feature/notes" }, editing: true, rename: "save" },
  { id: "worktree-branch-display-invalid", width: 360, direction: "ltr", props: { currentBranch: "@" }, editing: true, rename: "save" },
  { id: "worktree-branch-display-deferred", width: 360, direction: "ltr", props: { currentBranch: "feature/hold" }, rename: "pending" },
];
