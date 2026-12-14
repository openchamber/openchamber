export type OpenChamberToolsSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const TOOLS_SETTINGS_ORGANIZATION = "Northwind Traders & Café Research Group";

export const TOOLS_SETTINGS_WORKFLOW_POLICY = { enabled: true, autoApprove: "leads", webhooksReadOnly: false } as const;

export const TOOLS_SETTINGS_IMAGE_MODELS = [
  { value: "openai/gpt-image-2", name: "GPT Image 2", providerID: "openai" },
  { value: "google/imagen-4-ultra", name: "Imagen 4 Ultra with an extra long display name", providerID: "google" },
];

export const TOOLS_SETTINGS_UI_STATE = {
  agentControlToolEnabled: true,
  agentScheduleToolEnabled: false,
  agentWebToolEnabled: true,
  browserProvider: "builtin",
  agentBrowserSharesLogins: false,
  agentMemoryToolEnabled: true,
  agentMemoryFeatureAvailable: true,
  agentMemoryDreamingEnabled: true,
  agentMemoryDreamingModel: "",
  agentMemoryDreamingVariant: "",
  agentKnowledgeToolEnabled: true,
  agentNotifyToolEnabled: false,
  agentUsageToolEnabled: true,
  agentTerminalToolEnabled: false,
  agentActionsToolEnabled: true,
  agentRenderToolEnabled: true,
  agentImageToolEnabled: true,
  agentImageModel: "openai/gpt-image-2",
  agentSecretToolEnabled: false,
  agentWorkflowFeatureAvailable: true,
  agentWorkflowToolEnabled: true,
  agentWorkflowAutoApprove: false,
  agentWorkflowAutoApproveLeads: true,
  leadsAutoCompact: true,
};

export const openChamberToolsSettingsStates: readonly OpenChamberToolsSettingsState[] = [
  { id: "open-chamber-tools-settings-base", width: 720, direction: "ltr" },
  { id: "open-chamber-tools-settings-narrow", width: 320, direction: "ltr" },
  { id: "open-chamber-tools-settings-rtl", width: 720, direction: "rtl" },
];
