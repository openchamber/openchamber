import type { ConfigStore, ProviderModel } from "@/stores/config/types";

import type { MobileModelButtonProps } from "./mobile-model-button";

export type MobileModelButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  disabled?: boolean;
  props: Omit<MobileModelButtonProps, "onOpenModel" | "testID">;
};

export const mobileModelButtonLocale = "fr";
export const mobileModelButtonSpace = "/spaces/123456abcdef";
export const mobileModelButtonUnknownSpace = "/spaces/123456abcdee";
const loadingDirectory = "/fixture/loading";
const activeDirectory = "/fixture";
const providerId = "anthropic";
const sonnet = { providerId, modelId: "claude-sonnet" };
const long = { providerId, modelId: "claude-sonnet-long" };
const missing = { providerId, modelId: "claude-removed" };

function catalogModel(modelId: string, name: string): ProviderModel {
  return {
    id: `${providerId}/${modelId}`,
    modelID: modelId,
    providerID: providerId,
    name,
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    variants: [],
    time: { released: 0 },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: true,
    limit: { context: 0, output: 0 },
  };
}

const providers = [{
  id: providerId,
  name: "Anthropic",
  activation: "enabled",
  package: providerId,
  models: [
    catalogModel(sonnet.modelId, "Claude Sonnet"),
    catalogModel(long.modelId, "Claude Sonnet Extended Context Preview"),
  ],
}] satisfies ConfigStore["providers"];

const catalog = {
  providers,
  providersLoaded: true,
  agents: [],
  currentProviderId: providerId,
  currentModelId: sonnet.modelId,
  currentAgentName: undefined,
  selectedProviderId: providerId,
  agentModelSelections: {},
  defaultProviders: {},
};

export const mobileModelButtonConfig = {
  ...catalog,
  activeDirectoryKey: activeDirectory,
  directoryScoped: {
    [activeDirectory]: catalog,
    [mobileModelButtonSpace]: catalog,
    [mobileModelButtonUnknownSpace]: catalog,
    [loadingDirectory]: { ...catalog, providers: [], providersLoaded: false },
  },
} satisfies Partial<ConfigStore>;

export const mobileModelButtonStates: readonly MobileModelButtonState[] = [
  { id: "mobile-model-button-base", width: 320, direction: "ltr", props: {} },
  { id: "mobile-model-button-empty", width: 320, direction: "ltr", props: { model: null } },
  {
    id: "mobile-model-button-auto", width: 320, direction: "ltr",
    props: { model: { providerId: "openchamber", modelId: "auto" } },
  },
  {
    id: "mobile-model-button-loading", width: 320, direction: "ltr",
    props: { model: missing, columnDirectory: loadingDirectory },
  },
  {
    id: "mobile-model-button-unavailable", width: 320, direction: "ltr",
    props: { model: missing, columnDirectory: activeDirectory },
  },
  {
    id: "mobile-model-button-refused", width: 320, direction: "ltr",
    props: { model: sonnet, columnDirectory: mobileModelButtonSpace, refusedBySpace: true },
  },
  {
    id: "mobile-model-button-refused-and-unavailable", width: 320, direction: "ltr",
    props: { model: missing, columnDirectory: mobileModelButtonSpace, refusedBySpace: true },
  },
  {
    id: "mobile-model-button-space-offer-unknown", width: 320, direction: "ltr",
    props: { model: sonnet, columnDirectory: mobileModelButtonUnknownSpace },
  },
  { id: "mobile-model-button-narrow", width: 135, direction: "ltr", props: { model: long, className: "px-1" } },
  { id: "mobile-model-button-rtl", width: 320, direction: "rtl", props: { model: long } },
  { id: "mobile-model-button-disabled", width: 320, direction: "ltr", disabled: true, props: {} },
];
