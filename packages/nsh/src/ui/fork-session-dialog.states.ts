export const FORK_SESSION_FRAME = { width: 720, height: 720 };
export const FORK_SESSION_DIALOG_ID = "fork-session-dialog";
export const FORK_SESSION_PROJECT = "/work/openchamber";

export const forkSessionSeed = {
  providers: [
    {
      id: "openai",
      name: "OpenAI",
      models: [
        { id: "gpt-5.5", name: "GPT-5.5", providerID: "openai", variants: { low: {}, medium: {}, high: {} } },
        { id: "gpt-5.5-mini", name: "GPT-5.5 mini", providerID: "openai", variants: {} },
      ],
    },
  ],
  agents: [
    { id: "build", name: "build", displayName: "Build", mode: "primary", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] },
    { id: "plan", name: "plan", displayName: "Plan", mode: "primary", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] },
  ],
  currentProviderId: "openai",
  currentModelId: "gpt-5.5",
  currentVariant: "high",
  currentAgentName: "build",
  providersLoaded: true,
  agentsLoaded: true,
  settingsDefaultsLoaded: true,
};
