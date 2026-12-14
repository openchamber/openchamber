export type SidebarFooterState = {
  id: `sidebar-footer-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  props: { showRuntimeButtons?: boolean; showUpdateButton?: boolean };
};

export const sidebarFooterStates: readonly SidebarFooterState[] = [
  { id: "sidebar-footer-base", width: 320, direction: "ltr", props: {} },
  { id: "sidebar-footer-settings-only", width: 320, direction: "ltr", props: { showUpdateButton: false } },
  { id: "sidebar-footer-update-only", width: 320, direction: "ltr", props: { showRuntimeButtons: false } },
  { id: "sidebar-footer-empty", width: 320, direction: "ltr", props: { showRuntimeButtons: false, showUpdateButton: false } },
  { id: "sidebar-footer-narrow", width: 96, direction: "ltr", props: {} },
  { id: "sidebar-footer-rtl", width: 320, direction: "rtl", props: {} },
];

export const sidebarFooterContextStates = {
  desktop: { id: "sidebar-footer-desktop", width: 320, direction: "ltr", props: {} },
  remote: { id: "sidebar-footer-remote", width: 320, direction: "ltr", props: { showRuntimeButtons: false } },
  translated: { id: "sidebar-footer-translated", width: 96, direction: "rtl", props: {} },
  unassigned: { id: "sidebar-footer-unassigned", width: 320, direction: "ltr", props: { showUpdateButton: false } },
} as const satisfies Record<string, SidebarFooterState>;

export type SidebarFooterContext = keyof typeof sidebarFooterContextStates;

export const sidebarFooterContexts = ["desktop", "remote", "translated", "unassigned"] as const;
export const longSettingsBinding = "ctrl+super+shift+alt+k ctrl+super+shift+alt+j";
