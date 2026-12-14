export type SidebarPageRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  label: string;
  icon: string;
  open: boolean;
  shortcut: string | null;
};

export const SIDEBAR_PAGE_SHORTCUT_LABEL = "⌘⇧K";

export const sidebarPageRowStates: readonly SidebarPageRowState[] = [
  { id: "page-closed", width: 260, direction: "ltr", label: "Knowledge", icon: "sticky-note", open: false, shortcut: null },
  { id: "page-open", width: 260, direction: "ltr", label: "Knowledge", icon: "sticky-note", open: true, shortcut: null },
  { id: "page-shortcut", width: 260, direction: "ltr", label: "Workflows", icon: "flow-chart", open: false, shortcut: "open_archive" },
  { id: "page-long", width: 160, direction: "ltr", label: "A page with a very long name that truncates", icon: "global", open: false, shortcut: null },
  { id: "page-rtl", width: 260, direction: "rtl", label: "المعرفة", icon: "sticky-note", open: true, shortcut: null },
];
