type SessionReadMenuItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  session: "read" | "unread" | "missing" | "archived" | "child";
  disabled?: boolean;
  showShortcut?: boolean;
  iconClassName?: string;
  className?: string;
};

export const sessionReadMenuItemStates: readonly SessionReadMenuItemState[] = [
  { id: "session-read-menu-item-read", width: 320, direction: "ltr", session: "read" },
  { id: "session-read-menu-item-unread", width: 320, direction: "ltr", session: "unread" },
  { id: "session-read-menu-item-touch", width: 320, direction: "ltr", session: "unread", showShortcut: false },
  { id: "session-read-menu-item-disabled", width: 320, direction: "ltr", session: "read", disabled: true },
  { id: "session-read-menu-item-missing", width: 320, direction: "ltr", session: "missing" },
  { id: "session-read-menu-item-archived", width: 320, direction: "ltr", session: "archived" },
  { id: "session-read-menu-item-child", width: 320, direction: "ltr", session: "child" },
  { id: "session-read-menu-item-narrow", width: 144, direction: "ltr", session: "read", showShortcut: false },
  { id: "session-read-menu-item-rtl", width: 320, direction: "rtl", session: "read", iconClassName: "me-1 size-3.5", className: "ps-3" },
];

export const sessionReadShortcutStates = [
  { id: "session-read-menu-item-shortcut", width: 320, direction: "ltr" },
  { id: "session-read-menu-item-shortcut-rtl", width: 144, direction: "rtl" },
] as const;
