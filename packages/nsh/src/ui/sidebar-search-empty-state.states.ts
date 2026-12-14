export type SidebarSearchEmptyStateState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const sidebarSearchEmptyStateStates: readonly SidebarSearchEmptyStateState[] = [
  { id: "sidebar-search-empty-state-base", width: 320, direction: "ltr", props: {} },
  { id: "sidebar-search-empty-state-narrow", width: 160, direction: "ltr", props: {} },
  { id: "sidebar-search-empty-state-rtl", width: 320, direction: "rtl", props: {} },
];
