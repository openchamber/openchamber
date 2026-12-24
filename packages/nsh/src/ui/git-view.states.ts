import type { GitStatus } from "@/lib/api/types";
import type { PendingDiffScope } from "@/stores/useUIStore";

export type GitViewFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string | null;
  state: "no-directory" | "checking" | "worktree-loading" | "worktree-error" | "unreadable" | "nested" | "working" | "review";
  diffScope?: PendingDiffScope;
};

export const gitViewHeight = 400;
export const gitViewDiagnostic = "fatal: unsafe repository ownership at /fixture/مشروع-طويل-مع-عدة-مجلدات";
export const gitViewCleanLine = "Go ahead, prompt your way to some changes.";
export const cleanGitViewStatus: GitStatus = { current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true };

export const gitViewStates: readonly GitViewFixtureState[] = [
  { id: "git-view-no-directory", width: 380, direction: "ltr", directory: null, state: "no-directory" },
  { id: "git-view-checking", width: 380, direction: "ltr", directory: "/fixture/checking", state: "checking" },
  { id: "git-view-worktree-loading", width: 380, direction: "ltr", directory: "/fixture/pending", state: "worktree-loading" },
  { id: "git-view-worktree-error", width: 380, direction: "ltr", directory: "/fixture/failed", state: "worktree-error" },
  { id: "git-view-unreadable-rtl", width: 380, direction: "rtl", directory: "/fixture/مشروع-طويل-مع-عدة-مجلدات", state: "unreadable" },
  { id: "git-view-nested", width: 260, direction: "ltr", directory: "/fixture/folder", state: "nested" },
  { id: "git-view-working", width: 400, direction: "ltr", directory: "/fixture/working", state: "working", diffScope: "working" },
  { id: "git-view-review", width: 400, direction: "ltr", directory: "/fixture/review", state: "review", diffScope: "commit" },
  { id: "git-view-narrow", width: 160, direction: "ltr", directory: null, state: "no-directory" },
];
