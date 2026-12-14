import type { GitWorktreeArchive } from "@/lib/api/types";
import type { WorktreeMetadata } from "@/types/worktree";

export type WorktreeSectionContentState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  projectRef: { id: string; path: string } | null;
};

export const worktreeSectionContentStates: readonly WorktreeSectionContentState[] = [
  { id: "worktrees-no-project", width: 480, direction: "ltr", projectRef: null },
  { id: "worktrees-empty", width: 480, direction: "ltr", projectRef: { id: "project-app", path: "/work/app" } },
  { id: "worktrees-narrow", width: 220, direction: "ltr", projectRef: null },
  { id: "worktrees-rtl", width: 480, direction: "rtl", projectRef: { id: "project-app", path: "/work/app" } },
];

const worktree = (branch: string, label: string, path: string): WorktreeMetadata => ({
  path,
  projectDirectory: "/work/app",
  branch,
  label,
});

export const worktreeRows: WorktreeMetadata[] = [
  worktree("feature/sidebar", "Sidebar sync", "/work/app-worktrees/sidebar"),
  worktree("", "", "/work/app-worktrees/detached"),
  worktree("fix/перенесення-бічної-панелі-на-нативну-оболонку", "", "/work/app-worktrees/перенесення-бічної-панелі-на-нативну-оболонку"),
];

const archive = (id: string, title: string, branch: string, path: string): GitWorktreeArchive => ({
  id,
  ref: `refs/openchamber/archive/${id}`,
  commit: "0123456789abcdef",
  head: "0123456789abcdef",
  path,
  branch,
  branchExists: true,
  title,
  archivedAt: 1,
  sessionIds: [],
});

export const worktreeArchives: GitWorktreeArchive[] = [
  archive("a1", "Old experiment", "feature/old", "/work/app-worktrees/old"),
  archive("a2", "", "fix/busy", "/work/app-worktrees/busy"),
];
