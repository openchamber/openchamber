import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";

export const mobileWorkspaceStates = ["panel", "drawer", "closed", "closing", "single", "changes", "commit", "files", "terminal", "preview", "notes", "pages", "workflows", "covered", "guest-error", "rtl"] as const;
export type MobileWorkspaceState = typeof mobileWorkspaceStates[number];
export const workspaceDirectory = "/fixture/workspace";
export const workspaceInitialDiff = { path: "src/preview.ts", staged: false };
export const workspaceInitialCommit = { scope: "commit", directory: workspaceDirectory } as const;
export const workspaceSingleTab = ["changes", "files", "terminal", "preview", "notes"];
export const workspaceTab = (state: MobileWorkspaceState): MobileWorkspaceTab => {
  if (state === "commit") return "changes";
  if (state === "covered") return "workflows";
  if (state === "changes" || state === "files" || state === "terminal" || state === "preview" || state === "notes" || state === "pages" || state === "workflows") return state;
  return "status";
};
export const workspaceDrawer = (state: MobileWorkspaceState) => state === "drawer" || state === "closed" || state === "closing" || state === "rtl";
