export const toolbarActions = [
  { id: "pin", label: "Pin", icon: "check", pinned: true, pressed: true },
  { id: "find", label: "Find", icon: "search", shortcut: "⌘F" },
  { id: "settings", label: "Settings", icon: "settings-3", disabled: true },
] as const;
export const toolbarWidths = [240, 60];
