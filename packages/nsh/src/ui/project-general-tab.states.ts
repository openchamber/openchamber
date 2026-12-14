import type { ProjectSetup } from "@/lib/openchamberConfig";

export type ProjectGeneralTabState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  withProject: boolean;
  load: "loading" | "failed" | "ready";
  shared: "missing" | "ok" | "invalid";
  trust: "none" | "trusted" | "waiting";
  plansDir: string | null;
  notesTodosInRepository: boolean;
};

export const PROJECT_GENERAL_REF = { id: "proj_openchamber", path: "/Users/demo/projects/openchamber" };

export const projectGeneralSetup = (state: ProjectGeneralTabState): ProjectSetup => ({
  trust: { hash: state.trust === "none" ? null : "sha256:abc", trusted: state.trust !== "waiting" },
  setupWorktree: [],
  setupWorktreeWait: false,
  teardownWorktree: [],
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: state.shared,
    path: ".openchamber/project.json",
    reason: state.shared === "invalid" ? "Unexpected token } in JSON at position 42" : undefined,
    setupWorktree: [],
    setupWorktreeWait: null,
    teardownWorktree: [],
    projectActions: [],
    draftStarters: [],
    plansDir: state.plansDir,
  },
  personal: {
    setupWorktree: [],
    setupWorktreeWait: null,
    setupWorktreeMode: "append",
    teardownWorktree: [],
    createWorktreeCommand: "",
    projectActions: [],
    projectActionsPrimaryId: null,
    draftStarters: [],
    hiddenSharedActionIds: [],
    sharedTrust: null,
    notesTodosInRepository: state.notesTodosInRepository,
  },
});

const base = {
  width: 640,
  direction: "ltr",
  withProject: true,
  load: "ready",
  shared: "ok",
  trust: "trusted",
  plansDir: "docs/plans",
  notesTodosInRepository: true,
} as const;

export const projectGeneralTabStates: readonly ProjectGeneralTabState[] = [
  { id: "project-general-tab-ready", ...base },
  { id: "project-general-tab-waiting-trust", ...base, trust: "waiting", notesTodosInRepository: false },
  { id: "project-general-tab-missing", ...base, shared: "missing", trust: "none", plansDir: null },
  { id: "project-general-tab-invalid", ...base, shared: "invalid", trust: "none" },
  { id: "project-general-tab-loading", ...base, load: "loading", withProject: false },
  { id: "project-general-tab-failed", ...base, load: "failed" },
  { id: "project-general-tab-narrow", ...base, width: 320, trust: "waiting" },
  { id: "project-general-tab-rtl", ...base, direction: "rtl" },
];
