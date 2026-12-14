import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectEntry } from "@/lib/api/types";
import type { ProjectEnvironment } from "@/lib/environmentApi";
import type { ProjectSetup } from "@/lib/openchamberConfig";

export type ProjectSettingsPanelState = {
  id: string;
  tab: ProjectSettingsTab;
  frame: "page" | "dialog";
  close?: boolean;
  vscode?: boolean;
  setup?: "loading" | "failed";
  environment?: "loading" | "failed";
  width?: number;
  locale?: "ar" | "uk";
};

export const PANEL = "project-settings-panel";

export const project: ProjectEntry = {
  id: "reference-project",
  path: "/workspace/a-project-with-a-long-repository-name",
  label: "A project with a long repository name",
};

export const setup: ProjectSetup = {
  trust: { hash: null, trusted: true },
  setupWorktree: ["bun install"],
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
    setupWorktree: ["bun install"], setupWorktreeWait: null, setupWorktreeMode: "append", teardownWorktree: [],
    createWorktreeCommand: "", projectActions: [], projectActionsPrimaryId: null, draftStarters: [],
    hiddenSharedActionIds: [], sharedTrust: null, notesTodosInRepository: false,
  },
};

export const environment: ProjectEnvironment = { names: [], command: null, secrets: [], agents: true, status: null };

export const projectSettingsPanelStates: readonly ProjectSettingsPanelState[] = [
  { id: PANEL, tab: "general", frame: "page", close: true },
  { id: `${PANEL}-page-no-close`, tab: "general", frame: "page" },
  { id: `${PANEL}-dialog`, tab: "general", frame: "dialog", close: true },
  { id: `${PANEL}-actions`, tab: "actions", frame: "page" },
  { id: `${PANEL}-actions-loading`, tab: "actions", frame: "page", setup: "loading" },
  { id: `${PANEL}-actions-failed`, tab: "actions", frame: "page", setup: "failed" },
  { id: `${PANEL}-worktrees`, tab: "worktrees", frame: "page" },
  { id: `${PANEL}-environment`, tab: "environment", frame: "page" },
  { id: `${PANEL}-environment-loading`, tab: "environment", frame: "page", environment: "loading" },
  { id: `${PANEL}-environment-failed`, tab: "environment", frame: "page", environment: "failed" },
  { id: `${PANEL}-vscode`, tab: "environment", frame: "page", vscode: true },
  { id: `${PANEL}-narrow`, tab: "general", frame: "dialog", width: 340 },
  { id: `${PANEL}-rtl`, tab: "general", frame: "page", locale: "ar" },
  { id: `${PANEL}-uk`, tab: "general", frame: "page", locale: "uk" },
];

export function projectSettingsPanelState(id: string | null | undefined): ProjectSettingsPanelState {
  return projectSettingsPanelStates.find((candidate) => candidate.id === id) ?? projectSettingsPanelStates[0];
}
