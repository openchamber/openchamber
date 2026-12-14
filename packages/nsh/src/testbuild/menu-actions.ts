import { platform } from "nsh";

import { showOpenCodeStatus } from "@/lib/openCodeStatus";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { toast } from "../ui/toast";

export type MenuActionsNative = { switchProject: (path: string) => void };

const menuHasProjectItems = platform.os !== "macos";

export function registeredMenuShortcutIds(): readonly ShortcutActionId[] {
  return menuHasProjectItems ? ["open_git_panel", "show_diagnostics", "previous_project", "next_project"] : ["open_git_panel", "show_diagnostics"];
}

export function registerMenuActions(native: MenuActionsNative): () => void {
  const openRightSidebarGit = () => {
    const directory = useDirectoryStore.getState().currentDirectory;
    if (!directory) return;
    useUIStore.getState().openContextSurface(normalizeContextPanelDirectoryKey(directory), "git");
  };

  const downloadLogs = () => {
    void showOpenCodeStatus().catch(() => {
      toast.error(t("openCodeStatusDialog.toast.collectFailed"));
    });
  };

  const navigateProject = (direction: -1 | 1) => {
    const { activeProjectId, projects, setActiveProject } = useProjectsStore.getState();
    if (projects.length === 0) return;
    const currentIndex = projects.findIndex((project) => project.id === activeProjectId);
    let nextIndex = direction > 0 ? 0 : projects.length - 1;
    if (currentIndex >= 0) nextIndex = (currentIndex + direction + projects.length) % projects.length;
    const nextProject = projects[nextIndex];
    if (!nextProject || nextProject.id === activeProjectId) return;
    setActiveProject(nextProject.id);
    native.switchProject(nextProject.path);
  };

  const stops = [
    shortcutRegistry.register("open_git_panel", openRightSidebarGit),
    shortcutRegistry.register("show_diagnostics", downloadLogs),
  ];
  if (menuHasProjectItems) {
    stops.push(
      shortcutRegistry.register("previous_project", () => navigateProject(-1)),
      shortcutRegistry.register("next_project", () => navigateProject(1)),
    );
  }
  return () => stops.forEach((stop) => stop());
}
