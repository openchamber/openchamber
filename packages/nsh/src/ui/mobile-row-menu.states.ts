export type MobileRowMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  disabled?: boolean;
  defaultOpen?: boolean;
  empty?: boolean;
  longLabel?: boolean;
};

export const mobileRowMenuStates: readonly MobileRowMenuState[] = [
  { id: "mobile-row-menu-base", width: 320, direction: "ltr" },
  { id: "mobile-row-menu-disabled", width: 320, direction: "ltr", disabled: true },
  { id: "mobile-row-menu-empty", width: 320, direction: "ltr", empty: true },
  { id: "mobile-row-menu-narrow", width: 160, direction: "ltr", longLabel: true },
  { id: "mobile-row-menu-rtl", width: 320, direction: "rtl" },
  { id: "mobile-row-menu-open", width: 320, direction: "ltr", defaultOpen: true },
];

export const mobileRowMenuItems = [
  { id: "rename", label: "sessions.sidebar.session.menu.rename", disabled: false },
  { id: "pin", label: "sessions.sidebar.session.menu.pin", disabled: true },
  { id: "archive", label: "sessions.sidebar.bulkActions.archive", disabled: false },
] as const;

export const mobileRowMenuLabel = "mobile.sessions.untitled";
export const mobileRowMenuLongLabel = "mobile.sessions.newSessionAria";
