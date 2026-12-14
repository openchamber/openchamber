export type SidebarState = {
  id: string;
  isOpen: boolean;
  isMobile?: boolean;
  width?: number;
  rtl?: boolean;
  peek?: "in" | "out";
  content?: "long" | "loading" | "error" | "controls";
  topBar?: boolean;
  toggle?: boolean;
  selected?: boolean;
};

export const FRAME_WIDTH = 520;
export const FRAME_HEIGHT = 112;
export const SIDEBAR_ACTION_LABEL = "sessions.sidebar.group.empty.startSession";
export const SIDEBAR_DISABLED_LABEL = "sessions.sidebar.dialogs.cancel";
export const SIDEBAR_TOGGLE_LABEL = "commandPalette.item.toggleSidebar";
export const SIDEBAR_FIXTURE_ERROR = "Sidebar fixture failure";
export const SIDEBAR_LONG_TEXT = "errorBoundary.description";

export const sidebarRows: readonly (readonly SidebarState[])[] = [
  [
    { id: "sidebar-open", isOpen: true, topBar: true, content: "controls" },
    { id: "sidebar-closed", isOpen: false, topBar: true, content: "controls", toggle: true },
  ],
  [
    { id: "sidebar-peek-in", isOpen: false, peek: "in", topBar: true, content: "controls", toggle: true },
    { id: "sidebar-peek-out", isOpen: false, peek: "out", topBar: true, content: "controls", selected: true },
  ],
  [
    { id: "sidebar-rtl", isOpen: true, rtl: true, content: "long" },
    { id: "sidebar-narrow", isOpen: true, width: 264, content: "long" },
  ],
  [
    { id: "sidebar-loading", isOpen: true, content: "loading" },
    { id: "sidebar-error", isOpen: true, content: "error" },
  ],
  [
    { id: "sidebar-empty", isOpen: true },
    { id: "sidebar-mobile", isOpen: true, isMobile: true },
  ],
];

export const sidebarStates = sidebarRows.flat();
export const sidebarVariants = ["sidebar-animated", "sidebar-child-error", "sidebar-titlebar"] as const;
export type SidebarVariant = typeof sidebarVariants[number];
