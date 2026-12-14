export type SettingsSidebarSearchState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
};

export const settingsSidebarSearchStates: readonly SettingsSidebarSearchState[] = [
  { id: "settings-sidebar-search-empty", width: 280, direction: "ltr", value: "" },
  { id: "settings-sidebar-search-no-matches", width: 280, direction: "ltr", value: "  terminal  " },
  { id: "settings-sidebar-search-narrow", width: 160, direction: "ltr", value: "advanced terminal shortcuts and workspace permissions" },
  { id: "settings-sidebar-search-rtl", width: 280, direction: "rtl", value: "термінал" },
];
