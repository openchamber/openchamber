import type { ConfigStore, ProviderModel } from "@/stores/config/types";

import type { StatusRowContainerProps } from "./status-row-container";

type Working = NonNullable<StatusRowContainerProps["working"]>;

const idle: Working = {
  isWorking: false,
  status: null,
  isGenericStatus: true,
  isWaitingForPermission: false,
  abortActive: false,
  retryInfo: null,
  canBackground: false,
};

const composing: Working = {
  ...idle, isWorking: true, isGenericStatus: false, status: { key: "chat.agentStatus.composing" },
};

const model = { providerId: "openai", modelId: "gpt-5" };
const longModel = { ...model, modelId: "gpt-5-long" };
const catalogModel = (id: string, name: string): ProviderModel => ({
  id,
  modelID: id,
  name,
  providerID: model.providerId,
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: [],
  time: { released: 1 },
  cost: [],
  status: "active",
  enabled: true,
  limit: { context: 100_000, output: 16_000 },
});

export const statusRowContainerConfig = {
  currentAgentName: "build",
  providers: [{
    id: model.providerId,
    name: "OpenAI",
    activation: "auto",
    package: "@ai-sdk/openai",
    models: [
      catalogModel(model.modelId, "GPT-5"),
      catalogModel(longModel.modelId, "GPT-5 International Research and Engineering Preview for Extended Context"),
    ],
  }],
} satisfies Pick<ConfigStore, "currentAgentName" | "providers">;
export const statusRowContainerLocale = "uk";
export const statusRowContainerShortcut = "mod+shift+b";

export type StatusRowContainerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  source: "idle" | "empty" | "aborted" | "permission" | "text" | "shell" | "retry";
  props: Pick<StatusRowContainerProps, "activeModel" | "working">;
};

export const statusRowContainerStates: readonly StatusRowContainerState[] = [
  { id: "status-row-container-idle", width: 420, direction: "ltr", source: "idle", props: {} },
  {
    id: "status-row-container-generic", width: 420, direction: "ltr", source: "empty",
    props: { working: { ...idle, isWorking: true, status: { key: "chat.agentStatus.generic.calibrating" } } },
  },
  {
    id: "status-row-container-aborted", width: 420, direction: "ltr", source: "aborted",
    props: { activeModel: model, working: { ...idle, abortActive: true } },
  },
  {
    id: "status-row-container-permission", width: 420, direction: "ltr", source: "permission",
    props: { activeModel: model, working: { ...idle, isGenericStatus: false, isWaitingForPermission: true, status: { key: "chat.agentStatus.waitingPermission" } } },
  },
  {
    id: "status-row-container-composing", width: 420, direction: "ltr", source: "text",
    props: { activeModel: model, working: composing },
  },
  {
    id: "status-row-container-fallback", width: 420, direction: "ltr", source: "text",
    props: { activeModel: { providerId: "fixture-provider", modelId: "claude-sonnet-4-5" }, working: composing },
  },
  {
    id: "status-row-container-background", width: 420, direction: "ltr", source: "shell",
    props: {
      activeModel: model,
      working: { ...composing, status: { key: "chat.agentStatus.command" }, canBackground: true },
    },
  },
  {
    id: "status-row-container-retry", width: 420, direction: "ltr", source: "retry",
    props: { activeModel: model, working: { ...composing, retryInfo: { attempt: 1 } } },
  },
  {
    id: "status-row-container-retry-attempt", width: 420, direction: "ltr", source: "retry",
    props: { activeModel: model, working: { ...composing, retryInfo: { attempt: 3 } } },
  },
  {
    id: "status-row-container-retry-countdown", width: 420, direction: "ltr", source: "retry",
    props: { activeModel: model, working: { ...composing, retryInfo: { attempt: 3, next: 5_430_000 } } },
  },
  {
    id: "status-row-container-narrow", width: 160, direction: "ltr", source: "text",
    props: { activeModel: longModel, working: composing },
  },
  {
    id: "status-row-container-rtl", width: 420, direction: "rtl", source: "text",
    props: { activeModel: model, working: composing },
  },
];
