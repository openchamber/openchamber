export const sidebarTitleKey = "settings.page.projects.title";
export const sidebarMetadataPath = ".openchamber/project.json";

const actions = [
  { labelKey: "settings.common.actions.rename" },
  { labelKey: "settings.common.actions.delete", icon: "delete-bin", destructive: true },
] as const;

type SidebarActionState = {
  labelKey: (typeof actions)[number]["labelKey"];
  icon?: "delete-bin";
  destructive?: boolean;
};

export type SettingsSidebarItemState = {
  id: string;
  width: number;
  direction?: "ltr" | "rtl";
  title?: string;
  titleKey?: "settings.projects.notesTodos.inRepository";
  metadata?: boolean;
  icon?: boolean;
  selected?: boolean;
  actions?: readonly SidebarActionState[];
  touch?: boolean;
  open?: boolean;
};

export const settingsSidebarItemStates: readonly SettingsSidebarItemState[] = [
  { id: "settings-sidebar-item-base", width: 320 },
  { id: "settings-sidebar-item-desktop", width: 320, actions },
  { id: "settings-sidebar-item-selected", width: 320, selected: true, icon: true },
  { id: "settings-sidebar-item-empty-actions", width: 320, actions: [] },
  { id: "settings-sidebar-item-empty-title", width: 320, title: "" },
  { id: "settings-sidebar-item-narrow", width: 160, titleKey: "settings.projects.notesTodos.inRepository", icon: true, metadata: true },
  { id: "settings-sidebar-item-rtl", width: 320, direction: "rtl", title: "مشروع", icon: true, metadata: true },
  { id: "settings-sidebar-item-touch", width: 320, touch: true, actions },
];

export const settingsSidebarItemOpenState: SettingsSidebarItemState = {
  id: "settings-sidebar-item-touch-open",
  width: 320,
  touch: true,
  actions,
  open: true,
};
