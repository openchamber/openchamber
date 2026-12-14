import type { MainLayoutProps } from "./main-layout";

export type MainLayoutState = {
  id: string;
  width: number;
  direction?: "rtl";
  props: Pick<MainLayoutProps, "isSidebarOpen" | "sidebarPeek" | "isMobile" | "contextPanelDetached" | "contextSurfaceZones" | "surfacePages" | "openDialogs" | "isSettingsDialogOpen" | "isolatedSpacesEnabled" | "openGuestPageId">;
};

export const mainLayoutHeight = 540;
export const mainLayoutStates: readonly MainLayoutState[] = [
  { id: "base", width: 1120, props: { isSidebarOpen: true } },
  { id: "sidebar-closed", width: 1120, props: { isSidebarOpen: false } },
  { id: "bottom", width: 1120, props: { isSidebarOpen: true, contextSurfaceZones: { "*": "bottom" } } },
  { id: "detached", width: 1120, props: { isSidebarOpen: true, contextPanelDetached: true } },
  { id: "detached-bottom", width: 1120, props: { isSidebarOpen: true, contextPanelDetached: true, contextSurfaceZones: { "*": "bottom" } } },
  { id: "settings", width: 1120, props: { isSidebarOpen: true, isSettingsDialogOpen: true } },
  { id: "archive", width: 1120, props: { isSidebarOpen: true, surfacePages: ["archive"] } },
  { id: "usage", width: 1120, props: { isSidebarOpen: true, surfacePages: ["usage"] } },
  { id: "integrations", width: 1120, props: { isSidebarOpen: true, surfacePages: ["integrations"] } },
  { id: "overview", width: 1120, props: { isSidebarOpen: true, surfacePages: ["overview"] } },
  { id: "source-board", width: 1120, props: { isSidebarOpen: true, surfacePages: ["source-board"] } },
  { id: "scheduled-tasks", width: 1120, props: { isSidebarOpen: true, surfacePages: ["scheduled-tasks"] } },
  { id: "help", width: 1120, props: { isSidebarOpen: true, openDialogs: ["help"] } },
  { id: "missing-guest", width: 1120, props: { isSidebarOpen: true, openGuestPageId: "uninstalled" } },
  { id: "mobile", width: 370, props: { isMobile: true, isSidebarOpen: false } },
  { id: "rtl", width: 900, direction: "rtl", props: { isSidebarOpen: true, contextSurfaceZones: { "*": "bottom" } } },
];
