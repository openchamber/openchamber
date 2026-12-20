import type { ProjectEntry } from '@/lib/api/types';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { createContext, useContext } from 'react';

export const SettingsDirectoryContext = createContext<string | null | undefined>(undefined);

export const hasSettingsCheckout = (directory: string | null): boolean =>
  Boolean(directory && !/^\/nodes\/[0-9a-f]{12}@settings$/.test(directory));

export const resolveSettingsDirectory = (
  settingsProjectPath: string | null,
  projects: ProjectEntry[],
  activeProjectId: string | null,
): string | null => {
  if (settingsProjectPath && projects.some((project) => project.path === settingsProjectPath)) {
    return settingsProjectPath;
  }

  const activeProject = projects.find((project) => project.id === activeProjectId) ?? projects[0];
  return activeProject?.path ?? null;
};

export const useSettingsDirectory = (): string | null => {
  const explicit = useContext(SettingsDirectoryContext);
  const settingsProjectPath = useUIStore((state) => state.settingsProjectPath);
  const projects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);

  return explicit === undefined ? resolveSettingsDirectory(settingsProjectPath, projects, activeProjectId) : explicit;
};
