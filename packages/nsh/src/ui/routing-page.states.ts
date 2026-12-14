import type { RoutingConfig } from "@/lib/routing/routingApi";
import type { Agent, Model } from "@/lib/opencode/model";
import type { ProviderWithModelList } from "@/stores/config/types";
import type { RoutingAccess } from "./routing-page";

export type RoutingPageState = { id: string; width: number; direction: "ltr" | "rtl" };

export const routingBuiltins = [
  { id: "quick-question", name: "Quick question", description: "Short factual questions." },
  { id: "coding", name: "Coding", description: "Write or change code." },
  { id: "planning", name: "Planning", description: "Plan larger work before writing code." },
];

export const routingConfig: RoutingConfig = {
  enabled: true,
  fallback: { model: { providerID: "anthropic", modelID: "claude-sonnet" }, variant: null },
  minConfidence: 0.6,
  preserveCache: true,
  safetyNet: { enabled: true, threshold: 0.4 },
  categories: [
    { id: "quick-question", builtin: true, enabled: true, name: "Quick question", description: "Edited instructions.", model: { providerID: "openai", modelID: "gpt-5-mini" }, variant: "high", agent: null },
    { id: "coding", builtin: true, enabled: false, name: "Coding", description: "Write or change code.", model: null, variant: null, agent: "build" },
    { id: "release-notes", builtin: false, enabled: true, name: "Release notes written for the changelog of the next version", description: "Summaries of merged work.", model: null, variant: null, agent: null },
  ],
};

export const routingPageStates: readonly RoutingPageState[] = [
  { id: "routing-wide", width: 720, direction: "ltr" },
  { id: "routing-narrow", width: 360, direction: "ltr" },
  { id: "routing-rtl", width: 720, direction: "rtl" },
];

const model = (providerID: string, id: string, variants: string[] = []): Model => ({
  id, modelID: id, providerID, name: id, enabled: true, status: "active",
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: variants.map((id) => ({ id })), time: { released: 0 }, cost: [], limit: { context: 100000, output: 20000 },
});

export const routingProviders: ProviderWithModelList[] = [
  { id: "openai", name: "OpenAI", activation: "enabled", package: "", models: [model("openai", "gpt-5-mini", ["low", "high"])] },
  { id: "anthropic", name: "Anthropic", activation: "enabled", package: "", models: [model("anthropic", "claude-sonnet")] },
  { id: "opencode", name: "OpenCode", activation: "enabled", package: "", models: [model("opencode", "big-pickle")] },
];

export const routingAgents: Agent[] = [
  { id: "build", name: "build", displayName: "Build", mode: "primary", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] },
  { id: "helper", name: "helper", displayName: "Helper", mode: "subagent", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] },
];

export const routingDefaultFallback = { model: { providerID: "opencode", modelID: "big-pickle" }, variant: null };
export const routingNoFallback = { ...routingConfig, fallback: null };

const initialRouting = { available: true, autoReady: true, config: routingConfig, builtins: routingBuiltins, loaded: true, loadError: null };
type RoutingSeed = Omit<RoutingAccess, "load" | "saveConfig">;

export const routingScenarios = {
  ready: {},
  loading: { available: false, autoReady: false, loaded: false, config: null, builtins: [] },
  "no-config": { config: null },
  unavailable: { available: false },
  "load-error": { available: false, config: null, loadError: "Fixture server did not respond." },
  "stale-error": { loadError: "Fixture server did not respond." },
  disabled: { config: { ...routingConfig, enabled: false, preserveCache: undefined } },
  "no-fallback": { config: routingNoFallback },
  "too-few": { config: { ...routingConfig, categories: routingConfig.categories.slice(0, 1) } },
  empty: { config: { ...routingConfig, categories: [], preserveCache: false } },
  "not-ready": { autoReady: false, builtins: routingBuiltins.slice(0, 2) },
  "unknown-variant": { config: { ...routingConfig, categories: routingConfig.categories.map((category) =>
    category.id === "quick-question" ? { ...category, name: "", variant: "obsolete" } : category) } },
  prefilled: { config: routingNoFallback },
  translated: {},
  saving: {},
  "save-error": {},
} satisfies Record<string, Partial<RoutingSeed>>;

export function routingSeed(scenario: string): RoutingSeed {
  return { ...initialRouting, ...Object.entries(routingScenarios).find(([id]) => id === scenario)?.[1] };
}
