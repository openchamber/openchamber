export type VSCodeAppState = {
  id: string;
  width: number;
  panelType: "chat" | "settings";
  workspace?: string;
  rtl?: boolean;
  failReady?: boolean;
  missingActions?: boolean;
};

export const closeFailure = "The extension host could not activate the settings panel.";
export const sessionId = "ses_fixture_settings";
export const workspace = "/workspace/project";

export const vsCodeAppStates: readonly VSCodeAppState[] = [
  { id: "vs-code-app", width: 900, panelType: "chat", workspace },
  { id: "vs-code-app-no-workspace", width: 380, panelType: "chat" },
  { id: "vs-code-app-settings", width: 900, panelType: "settings", workspace },
  { id: "vs-code-app-settings-narrow", width: 549, panelType: "settings", workspace },
  { id: "vs-code-app-settings-rtl", width: 390, panelType: "settings", workspace, rtl: true },
  { id: "vs-code-app-settings-command-error", width: 760, panelType: "settings", workspace, failReady: true },
  { id: "vs-code-app-settings-no-actions", width: 760, panelType: "settings", workspace, missingActions: true },
];
