import type { WebSearchProviderAccess, WebSearchSelection } from "@/lib/opencode/websearch";
import type { WebSearchSnapshot } from "@/stores/useWebSearchStore";

export const WEB_SEARCH_ID = "web-search-page";
export const FIXTURE_WEB_SEARCH_KEY = "fixture-key-only";
export const FIXTURE_SEARCH_URL = "https://search.example.test";
const keyAccess: WebSearchProviderAccess = { key: { kind: "none" }, envNames: ["SEARCH_TEST_KEY"], connect: { kind: "key", fields: [] } };
const formAccess: WebSearchProviderAccess = { key: { kind: "none" }, envNames: [], connect: { kind: "form", methodID: "self-hosted", fields: [
  { key: "url", label: "Search URL", description: "The search server address", placeholder: FIXTURE_SEARCH_URL, required: true, url: true },
  { key: "region", label: "Region", description: null, placeholder: "europe", required: false, url: false },
] } };
const stored: WebSearchProviderAccess = { ...keyAccess, key: { kind: "stored", ids: ["fixture-saved"] } };
const environment: WebSearchProviderAccess = { ...keyAccess, key: { kind: "env", name: "SEARCH_TEST_KEY" } };
const noKey: WebSearchProviderAccess = { key: { kind: "unsupported" }, envNames: [], connect: null };
const providers = [{ id: "env", name: "Env Search" }, { id: "basic", name: "Basic Search" }, { id: "saved", name: "Saved Search" }, { id: "no-key", name: "Free Search" }];
const connectable = [{ id: "key", name: "Key Search" }, { id: "form", name: "Form Search" }];

export type WebSearchFixtureState = {
  id: string;
  load?: "pending" | "failed" | "needs-update";
  selection?: WebSearchSelection;
  empty?: boolean;
  unknownAccess?: boolean;
  enterprise?: boolean;
  machineLock?: string;
  projectOverride?: string;
  width?: number;
  rtl?: boolean;
};

export const webSearchStates: readonly WebSearchFixtureState[] = [
  { id: "providers" },
  { id: "pending", load: "pending" },
  { id: "failed", load: "failed" },
  { id: "needs-update", load: "needs-update" },
  { id: "empty", empty: true },
  { id: "unknown-keys", unknownAccess: true },
  { id: "random", selection: { kind: "random" } },
  { id: "off", selection: { kind: "off" } },
  { id: "in-use", selection: { kind: "provider", id: "basic" } },
  { id: "missing", selection: { kind: "provider", id: "retired" } },
  { id: "project-override", projectOverride: "/work/projects/dashboard/opencode.json" },
  { id: "enterprise", enterprise: true },
  { id: "machine", machineLock: "Build machine" },
  { id: "narrow-rtl", width: 345, rtl: true },
];

export function webSearchFixtureSnapshot(state: WebSearchFixtureState, scope: string): WebSearchSnapshot {
  return {
    scope, directory: null, providers: state.empty ? [] : providers, connectable: state.empty || state.unknownAccess ? [] : connectable,
    selection: state.selection ?? { kind: "default" },
    access: state.unknownAccess ? null : { key: keyAccess, basic: keyAccess, saved: stored, env: environment, form: formAccess, "no-key": noKey },
    projectOverride: state.projectOverride ?? null,
  };
}

export function storedFixtureCredential(snapshot: WebSearchSnapshot, providerId: string, saved: boolean): WebSearchSnapshot {
  const access = snapshot.access?.[providerId];
  if (!access) return snapshot;
  const provider = snapshot.connectable.find((entry) => entry.id === providerId);
  return {
    ...snapshot,
    providers: saved && provider ? [...snapshot.providers, provider] : snapshot.providers,
    connectable: saved ? snapshot.connectable.filter((entry) => entry.id !== providerId) : snapshot.connectable,
    access: { ...snapshot.access, [providerId]: { ...access, key: saved ? { kind: "stored", ids: ["fixture-saved"] } : { kind: "none" } } },
  };
}
