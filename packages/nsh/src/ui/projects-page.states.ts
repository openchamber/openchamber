import type { ProjectEntry } from "@/lib/api/types";
import type { ProjectSetup } from "@/lib/openchamberConfig";

export const fixtureProjects: ProjectEntry[] = [
  { id: "alpha", path: "/repo/alpha", label: "Alpha" },
  { id: "beta", path: "/repo/beta", label: "Beta", icon: "code" },
];

export const projectsPageStates = [
  { id: "projects-page", selected: "beta", tab: "general", width: 900, mobile: false, variant: "base" },
  { id: "projects-page-empty", selected: "no-such-project", tab: "general", width: 900, mobile: false, variant: "empty" },
  { id: "projects-page-fallback", selected: "no-such-project", tab: "general", width: 900, mobile: false, variant: "fallback" },
  { id: "projects-page-actions", selected: "beta", tab: "actions", width: 900, mobile: false, variant: "actions" },
  { id: "projects-page-worktrees", selected: "alpha", tab: "worktrees", width: 900, mobile: false, variant: "worktrees" },
  { id: "projects-page-environment", selected: "beta", tab: "environment", width: 900, mobile: false, variant: "environment" },
  { id: "projects-page-mobile", selected: "alpha", tab: "worktrees", width: 360, mobile: true, variant: "mobile" },
  { id: "projects-page-rtl", selected: "beta", tab: "general", width: 360, mobile: true, variant: "rtl" },
] as const;

export type PageState = typeof projectsPageStates[number];

export const setupFor = (path: string) => [`echo ${path.endsWith("alpha") ? "alpha" : "beta"}-1`, `echo ${path.endsWith("alpha") ? "alpha" : "beta"}-2`];

export const setupWith = (commands: string[]): ProjectSetup => ({
  trust: { hash: null, trusted: true },
  setupWorktree: commands,
  setupWorktreeWait: false,
  teardownWorktree: [],
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: "missing", path: ".openchamber/project.json", setupWorktree: [], setupWorktreeWait: null,
    teardownWorktree: [], projectActions: [], draftStarters: [], plansDir: null,
  },
  personal: {
    setupWorktree: commands, setupWorktreeWait: null, setupWorktreeMode: "append", teardownWorktree: [],
    createWorktreeCommand: "", projectActions: [], projectActionsPrimaryId: null, draftStarters: [],
    hiddenSharedActionIds: [], sharedTrust: null, notesTodosInRepository: false,
  },
});
