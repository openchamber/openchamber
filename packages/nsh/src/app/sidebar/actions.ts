import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { SessionSidebarProps } from "../../ui/session-sidebar";
import { readActiveSessionByProject, writeActiveSessionByProject } from "./active-session-by-project";

type Actions = NonNullable<SessionSidebarProps["actions"]>;
export type DraftOptions = Parameters<NonNullable<Actions["openNewSessionDraft"]>>[0];
type SaveData = Parameters<NonNullable<Actions["saveProject"]>>[1];

export type SidebarCallbacks = {
  onNewSession?: (options: DraftOptions) => void;
  onProjectChange?: (projectId: string, path: string) => void;
  onAddProject?: () => void;
};
export function sidebarActions(callbacks: SidebarCallbacks): Actions {
  const openDraft = (options: DraftOptions) => {
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      useSessionUIStore.getState().openNewSessionDraft(options);
      callbacks.onNewSession?.(options);
    });
  };
  return {
    setActiveProjectIdOnly: (id: string) => {
      useProjectsStore.getState().setActiveProjectIdOnly(id);
      const project = useProjectsStore.getState().projects.find((entry) => entry.id === id);
      if (project) callbacks.onProjectChange?.(project.id, project.path);
    },
    setSessionSwitcherOpen: (open: boolean) => useUIStore.getState().setSessionSwitcherOpen(open),
    openNewSessionDraft: openDraft,
    removeProject: (id: string) => useProjectsStore.getState().removeProject(id),
    reorderProjects: (from: number, to: number) => useProjectsStore.getState().reorderProjects(from, to),
    initialActiveSessionByProject: readActiveSessionByProject(),
    persistActiveSessionByProject: (value: Map<string, string>) => writeActiveSessionByProject(value),
    openProjectPicker: () => callbacks.onAddProject?.(),
    openWorktreesPage: (id: string) => useUIStore.getState().setWorktreesPageProjectId(id),
    openSettings: () => useUIStore.getState().setSettingsDialogOpen(true),
    openWorktreeDraft: (path: string, projectId?: string) => {
      const options = { selectedProjectId: projectId, directoryOverride: path, preserveDirectoryOverride: true };
      guardGuestPageLeave(() => {
        useUIStore.getState().closeMainSurfaces();
        useSessionUIStore.getState().openNewSessionDraft(options);
        callbacks.onNewSession?.(options);
      });
    },
    saveProject: (projectId: string, data: SaveData) => {
      useProjectsStore.getState().updateProjectMeta(projectId, {
        label: data.label,
        icon: data.icon,
        color: data.color,
        iconBackground: data.iconBackground,
        defaultAgent: data.defaultAgent ?? null,
        defaultModel: data.defaultModel ?? null,
        defaultVariant: data.defaultVariant ?? null,
      });
    },
  };
}
