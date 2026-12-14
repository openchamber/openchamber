import { useEffect, useMemo } from "react";

import type { SessionsFilter, ViewTarget } from "@/apps/deepLinks";
import type { useMobileDeepLinkHandlers as useReactMobileDeepLinkHandlers } from "@/apps/useMobileDeepLinkHandlers";

type MobileDeepLinkHandlers = {
  showChat: () => void;
  openSessions: (filter?: SessionsFilter) => void;
  openView: (target: ViewTarget) => void;
  openChanges: (options?: { path?: string; staged?: boolean }) => void;
  openSettings: (section?: string) => void;
  openPages: () => void;
};

type MobileShell = Parameters<typeof useReactMobileDeepLinkHandlers>[0] & {
  registerDeepLinkHandlers: (handlers: MobileDeepLinkHandlers) => () => void;
  blurFocusedInput: () => void;
  closeAllBackLayers: () => void;
  setSidebarFocus: (filter: "attention" | null) => void;
  clearRunOverview: () => void;
  setSettingsPageFromLink: (section: string) => void;
};

export function useMobileDeepLinkHandlers({
  isTabletLayout, workspaceAsPanel, setSidebarOpen, setSessionsSheetOpen, setWorkspaceTab, setWorkspaceOpen,
  setOpenReceivedPage, openSurface, openFilesSurface, openChangesSurface, openSettingsSurface, closeSurface,
  closeGuestPage, closeWorkspace, registerDeepLinkHandlers, blurFocusedInput, closeAllBackLayers, setSidebarFocus,
  clearRunOverview, setSettingsPageFromLink,
}: MobileShell): () => void {
  const handlers = useMemo<MobileDeepLinkHandlers>(() => {
    const clearCoveringLayers = () => {
      closeAllBackLayers();
      setOpenReceivedPage(null);
      closeSurface();
      closeGuestPage();
    };

    return {
      showChat: () => {
        clearCoveringLayers();
        closeWorkspace();
        setSessionsSheetOpen(false);
        clearRunOverview();
      },
      openSessions: (filter) => {
        if (filter === "attention") {
          blurFocusedInput();
          setSidebarFocus(filter);
          clearCoveringLayers();
          if (!workspaceAsPanel) closeWorkspace();
        } else {
          setSidebarFocus(null);
        }
        if (isTabletLayout) setSidebarOpen(true);
        else setSessionsSheetOpen(true);
      },
      openView: (target) => {
        if (target === "files") {
          openFilesSurface();
        } else if (target === "mcp") {
          setWorkspaceTab("status");
          setWorkspaceOpen(true);
        } else {
          openSurface(target);
        }
      },
      openChanges: ({ path, staged } = {}) => {
        openChangesSurface(path ? { path, staged: staged === true } : null);
      },
      openSettings: (section) => {
        if (section) setSettingsPageFromLink(section);
        openSettingsSurface(section ? "page-content" : "nav");
      },
      openPages: () => {
        clearCoveringLayers();
        setWorkspaceTab("pages");
        setWorkspaceOpen(true);
      },
    };
  }, [
    blurFocusedInput, clearRunOverview, closeAllBackLayers, closeGuestPage, closeSurface, closeWorkspace,
    isTabletLayout, openChangesSurface, openFilesSurface, openSettingsSurface, openSurface, setOpenReceivedPage,
    setSessionsSheetOpen, setSettingsPageFromLink, setSidebarFocus, setSidebarOpen, setWorkspaceOpen, setWorkspaceTab,
    workspaceAsPanel,
  ]);

  useEffect(() => registerDeepLinkHandlers(handlers), [handlers, registerDeepLinkHandlers]);
  return handlers.showChat;
}
