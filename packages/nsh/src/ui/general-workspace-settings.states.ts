export type GeneralWorkspaceSettingsState = { id: string; width: number; direction: "ltr" | "rtl" };

export const generalWorkspaceSettingsStates: readonly GeneralWorkspaceSettingsState[] = [
  { id: "general-workspace-settings-base", width: 640, direction: "ltr" },
  { id: "general-workspace-settings-narrow", width: 320, direction: "ltr" },
  { id: "general-workspace-settings-rtl", width: 640, direction: "rtl" },
];
