import type { SidebarTopBarProps } from "./sidebar-top-bar";

type SidebarTopBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  action?: "enabled" | "disabled" | "long-label";
  props: Pick<SidebarTopBarProps, "headerHeight" | "titlebarStartInset" | "titlebarControlsWidth" | "dragEnabled">;
};

export const slotActionKey = "sessions.sidebar.header.actions.searchSessions";
export const slotLongLabelKey = "sessions.sidebar.header.actions.markAllRead";
export const slotActionClass =
  "h-7 w-32 flex-row items-center justify-center rounded-md text-[13px] leading-[18px] text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover active:bg-interactive-active disabled:opacity-50";

export const sidebarTopBarStates: readonly SidebarTopBarState[] = [
  { id: "sidebar-top-bar-base", width: 320, direction: "ltr", action: "enabled", props: {} },
  { id: "sidebar-top-bar-narrow", width: 112, direction: "ltr", props: {} },
  {
    id: "sidebar-top-bar-no-drag", width: 320, direction: "ltr", action: "disabled",
    props: { headerHeight: 44, titlebarStartInset: 88, titlebarControlsWidth: 44, dragEnabled: false },
  },
  {
    id: "sidebar-top-bar-rtl", width: 320, direction: "rtl", action: "long-label",
    props: { headerHeight: 44, titlebarStartInset: 10, titlebarControlsWidth: 24 },
  },
];
