export const dropdownMenuFixture = {
  trigger: { id: "menu-trigger", label: "Options" },
  content: "menu-content",
  label: { id: "menu-label", text: "Session" },
  items: [
    { id: "menu-item", label: "Rename", icon: "edit-box" },
    { id: "menu-item-inset", label: "Duplicate", inset: true },
    { id: "menu-item-disabled", label: "Archive", disabled: true },
  ],
  separators: ["menu-separator", "menu-separator-2", "menu-separator-3"],
  checkboxes: [
    { id: "menu-checkbox", label: "Show sidebar", checked: true },
    { id: "menu-checkbox-off", label: "Show tokens", checked: false },
  ],
  radioLabel: { id: "menu-radio-label", text: "Sort by", inset: true },
  radios: [
    { id: "menu-radio-name", label: "Name", value: "name" },
    { id: "menu-radio-date", label: "Date", value: "date" },
  ],
  radioValue: "name",
  reason: "Connect a provider first",
  reasonItems: [{ id: "menu-reason-item", label: "Share" }],
  sub: {
    trigger: { id: "menu-sub-trigger", label: "Move to" },
    content: "menu-sub-content",
    items: [
      { id: "menu-sub-item", label: "openchamber" },
      { id: "menu-sub-item-2", label: "opencode" },
    ],
  },
  reasonSub: { id: "menu-reason-sub", label: "Export" },
  destructive: { id: "menu-item-destructive", label: "Delete", icon: "delete-bin" },
} as const;
