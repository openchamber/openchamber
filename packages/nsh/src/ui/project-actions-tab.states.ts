import type { ProjectSetup } from "@/lib/openchamberConfig";

type SetupLoad = { state: "loading" } | { state: "failed" } | { state: "ready"; setup: ProjectSetup };

export type ProjectActionsTabState = { id: string; width: number; direction: "ltr" | "rtl"; load: SetupLoad };

const baseSetup = (overrides: { status?: "missing" | "ok" | "invalid"; reason?: string; hidden?: string[] } = {}): ProjectSetup => ({
  trust: { hash: null, trusted: true },
  setupWorktree: [],
  setupWorktreeWait: false,
  teardownWorktree: [],
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: overrides.status ?? "ok",
    reason: overrides.reason,
    path: ".openchamber/project.json",
    setupWorktree: [],
    setupWorktreeWait: null,
    teardownWorktree: [],
    projectActions: [
      { id: "dev", name: "Dev server", command: "bun run dev", icon: "server", platforms: ["macos", "linux"] },
      { id: "lint", name: "Lint", command: "bun run lint", icon: "lint" },
    ],
    draftStarters: [],
    plansDir: null,
  },
  personal: {
    setupWorktree: [],
    setupWorktreeWait: null,
    setupWorktreeMode: "append",
    teardownWorktree: [],
    createWorktreeCommand: "",
    projectActions: [{ id: "deploy", name: "Deploy preview with a long name that keeps going", command: "bun run deploy --preview --region eu-central-1 --verbose", icon: "rocket" }],
    projectActionsPrimaryId: null,
    draftStarters: [],
    hiddenSharedActionIds: overrides.hidden ?? ["lint"],
    sharedTrust: null,
    notesTodosInRepository: false,
  },
});

export const projectActionsTabStates: readonly ProjectActionsTabState[] = [
  { id: "project-actions-tab-ready", width: 560, direction: "ltr", load: { state: "ready", setup: baseSetup() } },
  { id: "project-actions-tab-invalid", width: 560, direction: "ltr", load: { state: "ready", setup: baseSetup({ status: "invalid", reason: "Unexpected token } in JSON" }) } },
  { id: "project-actions-tab-loading", width: 560, direction: "ltr", load: { state: "loading" } },
  { id: "project-actions-tab-narrow", width: 280, direction: "ltr", load: { state: "ready", setup: baseSetup({ hidden: [] }) } },
  { id: "project-actions-tab-rtl", width: 560, direction: "rtl", load: { state: "ready", setup: baseSetup() } },
];
