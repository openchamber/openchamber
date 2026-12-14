import type { ProjectSetup } from "@/lib/openchamberConfig";

export type ProjectWorktreesTabLoad = { state: "loading" } | { state: "failed" } | { state: "ready"; setup: ProjectSetup };

export type ProjectWorktreesTabState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  load: ProjectWorktreesTabLoad;
  manage: boolean;
};

type SetupParts = {
  sharedStatus?: ProjectSetup["shared"]["status"];
  sharedSetup?: string[];
  sharedTeardown?: string[];
  personalSetup?: string[];
  personalTeardown?: string[];
  mode?: "append" | "replace";
  wait?: boolean;
  create?: string;
};

const setupOf = (parts: SetupParts): ProjectSetup => ({
  trust: { hash: null, trusted: true },
  setupWorktree: [...(parts.sharedSetup ?? []), ...(parts.personalSetup ?? [])],
  setupWorktreeWait: parts.wait ?? false,
  teardownWorktree: [...(parts.sharedTeardown ?? []), ...(parts.personalTeardown ?? [])],
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: parts.sharedStatus ?? "ok",
    path: "/repo/.openchamber/project.json",
    setupWorktree: parts.sharedSetup ?? [],
    setupWorktreeWait: null,
    teardownWorktree: parts.sharedTeardown ?? [],
    projectActions: [],
    draftStarters: [],
    plansDir: null,
  },
  personal: {
    setupWorktree: parts.personalSetup ?? [],
    setupWorktreeWait: parts.wait ?? null,
    setupWorktreeMode: parts.mode ?? "append",
    teardownWorktree: parts.personalTeardown ?? [],
    createWorktreeCommand: parts.create ?? "",
    projectActions: [],
    projectActionsPrimaryId: null,
    draftStarters: [],
    hiddenSharedActionIds: [],
    sharedTrust: null,
    notesTodosInRepository: false,
  },
});

const commands: SetupParts = {
  sharedSetup: ["bun install --frozen-lockfile", "cp $ROOT_PROJECT_PATH/.env .env"],
  personalSetup: ["bun run build:packages-that-take-a-while-to-compile-on-a-cold-cache"],
  personalTeardown: ["docker compose down"],
  wait: true,
  create: "git worktree add {path} -b {branch}",
};

export const projectWorktreesTabStates: readonly ProjectWorktreesTabState[] = [
  { id: "project-worktrees-tab-loading", width: 640, direction: "ltr", load: { state: "loading" }, manage: false },
  { id: "project-worktrees-tab-failed", width: 640, direction: "ltr", load: { state: "failed" }, manage: false },
  { id: "project-worktrees-tab-empty", width: 640, direction: "ltr", load: { state: "ready", setup: setupOf({}) }, manage: false },
  { id: "project-worktrees-tab-commands", width: 640, direction: "ltr", load: { state: "ready", setup: setupOf(commands) }, manage: true },
  { id: "project-worktrees-tab-replace", width: 640, direction: "ltr", load: { state: "ready", setup: setupOf({ ...commands, mode: "replace" }) }, manage: false },
  {
    id: "project-worktrees-tab-shared-invalid",
    width: 640,
    direction: "ltr",
    load: { state: "ready", setup: setupOf({ ...commands, sharedStatus: "invalid" }) },
    manage: false,
  },
  { id: "project-worktrees-tab-narrow", width: 320, direction: "ltr", load: { state: "ready", setup: setupOf(commands) }, manage: true },
  { id: "project-worktrees-tab-rtl", width: 640, direction: "rtl", load: { state: "ready", setup: setupOf(commands) }, manage: true },
];
