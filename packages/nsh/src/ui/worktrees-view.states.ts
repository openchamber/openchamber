export const worktreesViewProject = {
  id: "worktrees-view-project",
  path: "/workspace/worktrees-view",
};

export const otherWorktreesViewProject = {
  id: "worktrees-view-other",
  path: "/workspace/other",
};

export const worktreesViewLocale = "ar";
export const worktreesViewHeight = 172;

type WorktreesViewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  projectId: string | null;
};

export const worktreesViewStates: readonly WorktreesViewState[] = [
  { id: "worktrees-view-base", width: 1040, direction: "ltr", projectId: worktreesViewProject.id },
  { id: "worktrees-view-narrow", width: 196, direction: "ltr", projectId: worktreesViewProject.id },
  { id: "worktrees-view-rtl", width: 480, direction: "rtl", projectId: worktreesViewProject.id },
  { id: "worktrees-view-no-selection", width: 480, direction: "ltr", projectId: null },
  { id: "worktrees-view-missing-project", width: 480, direction: "ltr", projectId: "deleted-project" },
];

export function worktreesViewFixtureStates(requested: string | null) {
  const state = worktreesViewStates.find(({ id }) => id === requested);
  return state ? [state] : worktreesViewStates.filter(({ projectId }) => projectId === worktreesViewProject.id);
}
