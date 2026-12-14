import React from "react";

import type { getParentDirectoryPath } from "@/components/views/files/view/fileViewPaths";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { openDesktopFileInApp, openDesktopPath } from "@/lib/desktop";
import type { useI18n } from "@/lib/i18n";
import type { traitsOf } from "@/lib/locations/traits";
import type { useOpenInAppsStore } from "@/stores/useOpenInAppsStore";

import { toast } from "../../../../../ui/toast";

export type FileExternalActionsModules = {
  getParentDirectoryPath: typeof getParentDirectoryPath;
  openDesktopFileInApp: typeof openDesktopFileInApp;
  openDesktopPath: typeof openDesktopPath;
  traitsOf: typeof traitsOf;
  useOpenInAppsStore: typeof useOpenInAppsStore;
};

export function useFileExternalActions({ scope, tabs, files, t, modules }: {
  scope: Pick<ReturnType<typeof useFileScope>, "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  files: ReturnType<typeof useRuntimeAPIs>["files"];
  t: ReturnType<typeof useI18n>["t"];
  modules: FileExternalActionsModules;
}) {
  const { root } = scope;
  const { selectedFile } = tabs;
  const { getParentDirectoryPath, openDesktopFileInApp, openDesktopPath, traitsOf, useOpenInAppsStore } = modules;
  const onThisComputer = !traitsOf(root).foreignDisk;
  const canReveal = Boolean(files.revealPath) && onThisComputer;
  const openInApps = useOpenInAppsStore((state) => state.availableApps);
  const openInCacheStale = useOpenInAppsStore((state) => state.isCacheStale);
  const initializeOpenInApps = useOpenInAppsStore((state) => state.initialize);
  const loadOpenInApps = useOpenInAppsStore((state) => state.loadInstalledApps);

  React.useEffect(() => {
    initializeOpenInApps();
  }, [initializeOpenInApps]);

  const handleRevealPath = React.useCallback((targetPath: string) => {
    if (!files.revealPath) return;
    void files.revealPath(targetPath).catch(() => {
      toast.error(t("sidebarFilesTree.toast.revealFailed"));
    });
  }, [files, t]);

  const handleOpenInApp = React.useCallback(async (app: { id: string; appName: string }) => {
    if (!selectedFile?.path) {
      return;
    }

    const openedInApp = await openDesktopFileInApp(selectedFile.path, app.id, app.appName);
    if (openedInApp) {
      return;
    }

    const openedFile = await openDesktopPath(selectedFile.path, app.appName);
    if (openedFile) {
      return;
    }

    const fileDirectory = getParentDirectoryPath(selectedFile.path) || root;
    if (fileDirectory) {
      const openedDirectory = await openDesktopPath(fileDirectory, app.appName);
      if (openedDirectory) {
        return;
      }
    }
    toast.error(t("filesView.toast.openInAppFailed", { app: app.appName }));
  }, [getParentDirectoryPath, openDesktopFileInApp, openDesktopPath, root, selectedFile?.path, t]);

  return { canReveal, onThisComputer, openInApps, openInCacheStale, loadOpenInApps, handleRevealPath, handleOpenInApp };
}
