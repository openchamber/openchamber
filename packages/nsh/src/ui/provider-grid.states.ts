import type { ProviderCardStatus } from "@/components/sections/providers/providerAuth";
import type { IntegrationCatalog } from "@/lib/opencode/integration-catalog";
import type { IntegrationConnection } from "@/lib/opencode/model";

import type { BlockedProvider, GridProvider } from "./provider-grid";

const credential: IntegrationConnection = { type: "credential", id: "fixture-credential", label: "Workspace account", method: "oauth" };
const integration = (id: string, connections: IntegrationConnection[]) => ({ id, name: id, methods: [], connections });

function provider(id: string, name: string, models = 1): GridProvider {
  return {
    id, name, activation: "enabled", package: "fixture",
    models: Array.from({ length: models }, (_, index) => ({
      id: `${id}-${index}`, modelID: `${id}-${index}`, providerID: id, name: `Fixture ${index}`,
      capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
      cost: [], status: "active", enabled: true, limit: { context: 8192, output: 4096 },
    })),
  };
}

export const PROVIDERS = [
  provider("opencode", "OpenCode Zen", 2),
  provider("opencode-go", "OpenCode Go"),
  provider("anthropic", "Anthropic"),
  provider("google", "Google"),
  provider("no-models", "No models configured", 0),
  provider("custom-source", "Довга назва провайдера для перевірки перенесення тексту"),
  provider("openai", "OpenAI"),
];
export const CATALOG: IntegrationCatalog = {
  webSearchIds: null,
  integrations: [
    integration("opencode", [credential]),
    integration("opencode-go", [{ ...credential, id: "more-accounts" }]),
    integration("anthropic", []),
    integration("openai", [{ ...credential, status: { status: "needs_auth", message: "Sign in again" } }]),
    integration("no-models", [credential]),
    integration("google", [{ type: "env", name: "GOOGLE_API_KEY" }]),
  ],
};
export const STATUSES: ReadonlyMap<string, ProviderCardStatus> = new Map([
  ["opencode", { kind: "connected" }],
  ["opencode-go", { kind: "accounts", count: 2 }],
  ["anthropic", { kind: "signInNeeded" }],
  ["openai", { kind: "reauthNeeded" }],
  ["no-models", { kind: "noModels" }],
  ["google", { kind: "environment" }],
]);
export const BLOCKED: readonly BlockedProvider[] = [
  { id: "blocked", name: "Blocked provider", policy: { path: "/settings/opencode.json", resource: "blocked", effect: "deny" } },
  { id: "restricted", name: "restricted", policy: { path: null, resource: "restricted", effect: "deny" } },
];

export const GRID_MODES = ["normal", "enterprise", "policy-missing", "policy-unreadable", "classifier-ready", "classifier-off", "classifier-not-set-up"] as const;
export type GridMode = typeof GRID_MODES[number];
export const gridStates = [
  { id: "provider-grid-empty", width: 730, kind: "empty" },
  { id: "provider-grid-catalog", width: 900, kind: "catalog" },
  { id: "provider-grid-catalog-pending", width: 450, kind: "catalog-pending" },
  { id: "provider-grid-disabled", width: 600, kind: "disabled" },
  { id: "provider-grid-disabled-locked", width: 600, kind: "disabled-locked" },
  { id: "provider-grid-machine", width: 570, kind: "machine" },
  { id: "provider-grid-narrow", width: 300, kind: "catalog" },
  { id: "provider-grid-rtl", width: 360, kind: "catalog-pending", direction: "rtl" },
] as const;

export function gridData(state: typeof gridStates[number]) {
  const { id, kind } = state;
  const disabled = kind === "disabled" || kind === "disabled-locked";
  return {
    directory: `/fixtures/${id}`,
    providers: kind === "empty" || disabled ? [] : kind === "catalog" && id !== "provider-grid-narrow" ? PROVIDERS : PROVIDERS.slice(0, 2),
    catalog: kind === "catalog" ? CATALOG : null,
    requestedProviderId: kind === "disabled" ? "fixture-disabled" : undefined,
    disabledProviders: { ids: disabled ? ["fixture-disabled"] : [], status: "ready" as const },
    lock: kind === "disabled-locked",
    machineLock: kind === "machine" ? "Remote machine" : null,
  };
}
