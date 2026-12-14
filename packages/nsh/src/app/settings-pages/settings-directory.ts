import type { ProjectEntry } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";

const SETTINGS_PLACEHOLDER = /^\/nodes\/[0-9a-f]{12}@settings$/;

export const hasSettingsCheckout = (directory: string | null): boolean =>
  Boolean(directory && !SETTINGS_PLACEHOLDER.test(directory));

export const resolveSettingsDirectory = (
  settingsProjectPath: string | null,
  projects: readonly ProjectEntry[],
  activeProjectId: string | null,
): string | null => {
  if (settingsProjectPath && projects.some((project) => project.path === settingsProjectPath)) return settingsProjectPath;
  const activeProject = projects.find((project) => project.id === activeProjectId) ?? projects[0];
  return activeProject?.path ?? null;
};

export function settingsDirectory(): () => string | null {
  const settingsProjectPath = select(useUIStore, (state) => state.settingsProjectPath);
  const projects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  return () => resolveSettingsDirectory(settingsProjectPath(), projects(), activeProjectId());
}
