export type SessionMenuSlotsState = {
  id: `session-menu-slots-${string}`;
  kind: "dropdown" | "context";
  width: number;
  direction: "ltr" | "rtl";
  open?: boolean;
  subOpen?: boolean;
  itemDisabled?: boolean;
  subDisabled?: boolean;
  localized?: boolean;
};

export const sessionMenuSlotsStates: readonly SessionMenuSlotsState[] = [
  { id: "session-menu-slots-dropdown-closed", kind: "dropdown", width: 416, direction: "ltr" },
  { id: "session-menu-slots-dropdown-open", kind: "dropdown", width: 416, direction: "ltr", open: true },
  { id: "session-menu-slots-dropdown-sub-open", kind: "dropdown", width: 416, direction: "ltr", open: true, subOpen: true },
  { id: "session-menu-slots-dropdown-disabled", kind: "dropdown", width: 416, direction: "ltr", open: true, itemDisabled: true, subDisabled: true },
  { id: "session-menu-slots-narrow-uk", kind: "dropdown", width: 152, direction: "ltr", open: true, localized: true },
  { id: "session-menu-slots-rtl", kind: "dropdown", width: 416, direction: "rtl", open: true, subOpen: true },
  { id: "session-menu-slots-context-closed", kind: "context", width: 416, direction: "ltr" },
  { id: "session-menu-slots-context-open", kind: "context", width: 416, direction: "ltr", open: true, subOpen: true, itemDisabled: true },
];

export const sessionMenuSlotsLabels = {
  trigger: "sessions.sidebar.session.menu.label",
  rename: "sessions.sidebar.session.menu.rename",
  long: "sessions.sidebar.session.menu.openMiniChatWindow",
  copy: "sessions.sidebar.session.menu.copyId",
  sub: "sessions.sidebar.folders.moveToFolder",
  inner: "sessions.sidebar.session.moveToWorktree.main",
  innerNext: "sessions.sidebar.session.moveToWorktree.current",
} as const;

export const sessionMenuSlotsFrameHeight = 164;
export const sessionMenuSlotsColumnWidth = 416;
