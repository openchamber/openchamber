export const gitSidebarColumnFixtureLocale = "fr";
export const gitSidebarColumnSavedWidth = 520;
export const gitSidebarColumnFrameHeight = 96;

export const gitSidebarColumnStates = [
  {
    id: "git-sidebar-column-base",
    width: 1000,
    direction: "ltr",
    file: "packages/ui/src/components/views/git/UnifiedWorkingChangesBody.tsx",
  },
  { id: "git-sidebar-column-empty", width: 920, direction: "ltr", empty: true },
  { id: "git-sidebar-column-narrow", width: 720, direction: "ltr" },
  { id: "git-sidebar-column-rtl", width: 920, direction: "rtl" },
] as const;
