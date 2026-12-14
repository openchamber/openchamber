import type { ConnectableProvider } from "@/components/sections/providers/connectableProviders";
import type { Model, Provider } from "@/lib/opencode/model";
import type { IntegrationCatalog } from "@/lib/opencode/integration-catalog";

export const providerPageDirectory = "/fixture";
export const providerPageConnected = "anthropic";
export const providerPageCandidate = "openai";

export const providerPageModels: Model[] = [
  { id: "sonnet", modelID: "sonnet", providerID: providerPageConnected, name: "Sonnet", capabilities: { tools: true, input: ["text", "image"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 200_000, output: 8_000 } },
  { id: "haiku", modelID: "haiku", providerID: providerPageConnected, name: "Haiku", capabilities: { tools: false, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 100_000, output: 4_000 } },
];

export const providerPageProvider: Provider = {
  id: providerPageConnected,
  name: "Anthropic",
  activation: "enabled",
  package: "@opencode/ai/providers/anthropic",
};

export const providerPageCatalog: IntegrationCatalog = {
  webSearchIds: new Set(),
  integrations: [
    { id: providerPageConnected, name: "Anthropic", methods: [{ type: "key" }], connections: [{ type: "credential", id: "work", label: "Work", method: "key" }] },
    { id: providerPageCandidate, name: "OpenAI", methods: [{ type: "key" }], connections: [] },
  ],
};

export const providerPageConnectable: ConnectableProvider[] = [{ id: providerPageCandidate, name: "OpenAI" }];

export type ProvidersPageState = {
  id: string;
  branch: "grid" | "empty-grid" | "locked" | "detail" | "empty-models" | "missing-auth" | "loading-auth" | "picker" | "picker-loading" | "picker-failed" | "candidate" | "custom" | "classification";
  width: number;
  height: number;
  direction: "ltr" | "rtl";
};

const state = (branch: ProvidersPageState["branch"], width = 640, direction: "ltr" | "rtl" = "ltr"): ProvidersPageState =>
  ({ id: `providers-page-${branch}${direction === "rtl" ? "-rtl" : ""}`, branch, width, height: 480, direction });

export const providersPageStates = [
  state("grid"), state("empty-grid"), state("locked"), state("detail"), state("empty-models"), state("missing-auth"),
  state("loading-auth"), state("picker"), state("picker-loading"), state("picker-failed"), state("candidate"),
  state("custom"), state("classification"), state("detail", 330, "rtl"),
];

export const providersPageStateOf = (id: string) => providersPageStates.find((state) => state.id === id) ?? providersPageStates[0]!;
