export type UsageSidebarState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
};

export const USAGE_SIDEBAR_SELECTED = "codex";

export const usageSidebarStates: readonly UsageSidebarState[] = [
  { id: "usage-sidebar-base", width: 264, height: 640, direction: "ltr" },
  { id: "usage-sidebar-narrow", width: 200, height: 420, direction: "ltr" },
  { id: "usage-sidebar-rtl", width: 264, height: 420, direction: "rtl" },
];
