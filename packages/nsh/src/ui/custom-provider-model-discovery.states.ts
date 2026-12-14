import type { DiscoveredModel } from "@/components/sections/providers/discovered-model";

export type CustomProviderModelDiscoveryState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  models: DiscoveredModel[];
  existingIds: string[];
};

const model = (id: string, context?: number, output?: number): DiscoveredModel => ({
  id,
  name: id,
  limit: context || output ? { context, output } : undefined,
});

const few: DiscoveredModel[] = [
  model("llama-3.3-70b-instruct", 131072, 8192),
  model("qwen2.5-coder-32b", 32768),
  model("mistral-small-latest"),
];

const many: DiscoveredModel[] = Array.from({ length: 12 }, (_, index) =>
  model(`model-${String(index + 1).padStart(2, "0")}`, index % 3 === 0 ? 200000 : undefined, index % 2 === 0 ? 16384 : undefined)).map((entry) =>
  entry.id === "model-12" ? { ...entry, metadata: { providerID: "custom", modelID: "model-12", name: "Lunar Instruct" } } : entry);

const fromMetadata: DiscoveredModel[] = [
  { id: "glm-4.6", name: "glm-4.6", metadata: { providerID: "zai", modelID: "glm-4.6", name: "GLM 4.6", limit: { context: 204800, output: 131072 } } },
  { id: "kimi-k2", name: "kimi-k2", limit: { output: 32768 }, metadata: { providerID: "moonshot", modelID: "kimi-k2", limit: { context: 262144, output: 65536 } } },
];

const longIds: DiscoveredModel[] = [
  model("accounts/fireworks/models/deepseek-r1-distill-llama-70b-instruct-preview", 65536, 8192),
  model("модель-з-дуже-довгою-назвою-для-перевірки-обрізання"),
];

export const customProviderModelDiscoveryStates: readonly CustomProviderModelDiscoveryState[] = [
  { id: "discovery-few", width: 480, direction: "ltr", models: few, existingIds: ["qwen2.5-coder-32b"] },
  { id: "discovery-many", width: 480, direction: "ltr", models: many, existingIds: [] },
  { id: "discovery-all-added", width: 480, direction: "ltr", models: few, existingIds: few.map((entry) => entry.id) },
  { id: "discovery-narrow", width: 260, direction: "ltr", models: longIds, existingIds: [] },
  { id: "discovery-metadata", width: 480, direction: "ltr", models: fromMetadata, existingIds: [] },
  { id: "discovery-empty", width: 480, direction: "ltr", models: [], existingIds: [] },
  { id: "discovery-rtl", width: 480, direction: "rtl", models: few, existingIds: [] },
];
