import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";

export type ProjectSelectorState = {
  id: string;
  projects: readonly DraftTargetProject[];
  directory: string | null;
  machine?: string;
  area?: SettingsTargetArea;
  activeCheckout?: DraftTargetProject;
  mobile?: boolean;
  vscode?: boolean;
  direction?: "ltr" | "rtl";
  width?: number;
};

export const PROJECT_SELECTOR = "settings-project-selector";
export const PROJECTS = Array.from({ length: 55 }, (_, index) => ({
  id: `project-${index}`,
  path: `/projects/${index}`,
  label: `Project ${String(index).padStart(2, "0")}`,
}));
export const PROJECT_MACHINE = "123456abcdef";
export const PROJECT_MACHINE_DIRECTORY = `/nodes/${PROJECT_MACHINE}/repo`;
export const PROJECT_MACHINE_WORKTREE = `/nodes/${PROJECT_MACHINE}/worktrees/feature`;
const PROJECT_MACHINE_OTHER = `/nodes/${PROJECT_MACHINE}/other`;
const LOCAL = PROJECTS.slice(0, 3);

export const projectSelectorStates: readonly ProjectSelectorState[] = [
  { id: "desktop", projects: LOCAL, directory: "/projects/0" },
  { id: "mobile", projects: PROJECTS, directory: "/projects/0", mobile: true },
  { id: "global", projects: LOCAL, directory: null },
  { id: "none", projects: [], directory: null },
  { id: "vscode", projects: LOCAL, directory: "/projects/0", vscode: true },
  { id: "paired", machine: PROJECT_MACHINE, area: "library", directory: PROJECT_MACHINE_DIRECTORY, projects: [
    { id: PROJECT_MACHINE_DIRECTORY, path: PROJECT_MACHINE_DIRECTORY, label: "Remote checkout" },
    { id: PROJECT_MACHINE_OTHER, path: PROJECT_MACHINE_OTHER, label: "Other checkout" },
  ] },
  { id: "unlisted", machine: PROJECT_MACHINE, area: "library", directory: PROJECT_MACHINE_WORKTREE, projects: [
    { id: PROJECT_MACHINE_DIRECTORY, path: PROJECT_MACHINE_DIRECTORY, label: "Remote checkout" },
  ], activeCheckout: { id: PROJECT_MACHINE_WORKTREE, path: PROJECT_MACHINE_WORKTREE, label: "/worktrees/feature" } },
  { id: "narrow-rtl", projects: [{ id: "rtl", path: "/projects/rtl", label: "مشروع باسم طويل جدًا يظهر في مساحة ضيقة", icon: "rocket", color: "blue" }], directory: "/projects/rtl", direction: "rtl", width: 164 },
];
