export const projectActionsFixtureLocale = "de";
export const scopeProject = { id: "project", path: "/workspace/project" };
export const scopeLocalDirectory = "/workspace/project/worktree";
export const scopeRemoteDirectory = "/space/project";
export const scopeModes = ["none", "local", "preparing", "ready", "ready-without-owner"] as const;
export type ScopeMode = (typeof scopeModes)[number];

type ProjectActionsProviderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  message?: "projectActions.dialog.title" | "projectActions.dialog.description";
};

export const projectActionsProviderStates: readonly ProjectActionsProviderState[] = [
  { id: "project-actions-provider-base", width: 320, direction: "ltr", message: "projectActions.dialog.title" },
  { id: "project-actions-provider-children-long", width: 560, direction: "ltr", message: "projectActions.dialog.description" },
  { id: "project-actions-provider-narrow", width: 160, direction: "ltr", message: "projectActions.dialog.title" },
  { id: "project-actions-provider-rtl", width: 320, direction: "rtl", message: "projectActions.dialog.title" },
  { id: "project-actions-provider-empty", width: 320, direction: "ltr" },
];
