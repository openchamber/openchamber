import type { SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";
import type { SpaceEntry, SpaceJournal } from "@/lib/spaces/spaces-api";

export const ACCESS_FRAME = { width: 720, height: 760 };

export const SPACE_ID = "0123456789ab";
export const SPACE_PROJECT = "/work/app";

export const accessEntry: SpaceEntry = {
  id: SPACE_ID,
  name: "login-flow",
  taskTitle: null,
  placeId: "local",
  machine: null,
  projectDirectory: SPACE_PROJECT,
  directory: "/spaces/login-flow",
  projectFolder: { path: SPACE_PROJECT, found: true },
  state: "running",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: ["registry.npmjs.org", "api.github.com"] },
  grants: [
    { kind: "model", id: "g-anthropic", provider: "anthropic", upstream: "https://api.anthropic.com/v1", source: { kind: "env", name: "ANTHROPIC_API_KEY" }, url: "http://gatekeeper/anthropic" },
    { kind: "login", id: "g-openai", provider: "openai", method: "chatgpt", url: "http://gatekeeper/openai" },
  ],
  access: "granted",
  needsAccess: ["g-openai"],
  accessFailures: [],
  damage: null,
  setup: null,
};

export const accessCatalog = [
  { id: "anthropic", name: "Anthropic", supported: true, storedKey: true, storedLogin: false },
  { id: "openai", name: "OpenAI", supported: true, storedKey: false, storedLogin: true },
];

export const accessCustom = [
  { id: "local-llm", name: "Local LLM", package: "@ai-sdk/openai-compatible", baseURL: "http://localhost:1234/v1", loopback: true, models: ["qwen"], hasKey: false, supported: false },
];

export const accessLogins = [
  { provider: "openai", method: "chatgpt", expires: null, state: "usable" as const },
  { provider: "github-copilot", method: "device", expires: null, state: "expired" as const },
];

export const accessProviders: SpaceModelProviderOption[] = [
  { id: "anthropic", name: "Anthropic", key: { upstream: "https://api.anthropic.com/v1", envName: "ANTHROPIC_API_KEY" }, storedKey: true, storedLogin: false, custom: null },
  { id: "openai", name: "OpenAI", key: { upstream: "https://api.openai.com/v1", envName: "OPENAI_API_KEY" }, storedKey: false, storedLogin: true, custom: null },
  { id: "github-copilot", name: "GitHub Copilot", key: null, storedKey: false, storedLogin: false, custom: null },
  { id: "local-llm", name: "Local LLM", key: null, storedKey: false, storedLogin: false, custom: { hasKey: false, loopback: true, blocked: "unsupported" } },
];

export const accessJournal: SpaceJournal = {
  since: "2026-12-01T08:00:00.000Z",
  dropped: 3,
  records: [
    { at: "2026-12-01T09:10:00.000Z", listener: "http", host: "pypi.org", port: 443, decision: "deny:not-on-allowlist" },
    { at: "2026-12-01T09:12:00.000Z", listener: "http", host: "pypi.org", port: 443, decision: "deny:not-on-allowlist" },
    { at: "2026-12-01T09:05:00.000Z", listener: "tcp", host: "example.com", port: 8443, decision: "deny:port" },
    { at: "2026-12-01T09:01:00.000Z", listener: "tcp", host: "10.0.0.5", port: 22, decision: "deny:blocked-address" },
    { at: "2026-12-01T09:00:00.000Z", listener: "http", host: "registry.npmjs.org", port: 443, decision: "allow" },
  ],
};
