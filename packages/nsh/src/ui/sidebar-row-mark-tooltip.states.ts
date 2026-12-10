export const sidebarRowMarkTooltipFixture = {
  triggerId: "sidebar-row-mark-trigger",
  iconId: "sidebar-row-mark-icon",
  popupId: "sidebar-row-mark-popup",
  nextFocusId: "sidebar-row-mark-next-focus",
  labelKey: "sessions.sidebar.session.status.permissionRequiredOpen",
  changedLabelKey: "sessions.sidebar.session.status.permissionRequired",
  changeLabelKey: "F2",
  paddingBlock: 72,
  paddingInline: 192,
  gap: 24,
} as const;

export const sidebarRowMarkTooltipStates = [
  { id: "closed", actions: [], expected: { popup: "absent", activations: 0 } },
  { id: "hover", actions: ["hover-trigger"], expected: { popup: "initial-label", activations: 0 } },
  { id: "keyboard-focus", actions: ["tab-to-trigger"], expected: { popup: "initial-label", activations: 0 } },
  { id: "leave-focus", actions: ["tab-to-trigger", "tab-to-next"], expected: { popup: "absent", activations: 0 } },
  { id: "changed-label", actions: ["tab-to-trigger", "change-label-key"], expected: { popup: "changed-label", activations: 0 } },
  { id: "child-acts", actions: ["hover-trigger", "click-trigger"], expected: { popup: "absent", activations: 1 } },
  { id: "top-placement", actions: ["hover-trigger"], expected: { popup: "initial-label", side: "top", gap: 6, activations: 0 } },
] as const;
