import type { AgentEntityEnvelope, AgentWithExtras } from "@/stores/useAgentsStore";

export const PAGE_AGENT_NAME = "reviewer";

export const pageDraft = { name: PAGE_AGENT_NAME, scope: "user" as const, description: "Reviews every change before it lands" };

export const pageAgent = (overrides: { description?: string; system?: string } = {}): AgentWithExtras => ({
  id: PAGE_AGENT_NAME,
  name: PAGE_AGENT_NAME,
  displayName: "Reviewer",
  mode: "subagent",
  request: { settings: {}, headers: {}, body: {} },
  hidden: false,
  permissions: [],
  ...overrides,
});

const loadedEntity: AgentEntityEnvelope = {
  source: "md",
  scope: "user",
  path: "/home/me/.config/opencode/agents/reviewer.md",
  legacy: false,
  config: {
    description: "Reviews every change before it lands",
    mode: "primary",
    model: "anthropic/claude-sonnet",
    steps: 20,
    system: "You review diffs. Point at the line, say what breaks, propose the smallest fix.",
    color: "#3e63dd",
    request: { body: { temperature: 0.5, top_p: 0.9 } },
  },
};

const runtimeEntity: AgentEntityEnvelope = {
  source: "none",
  scope: null,
  path: "/home/me/.config/opencode/opencode.json",
  legacy: true,
  config: {},
};

export type AgentsPageState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string;
  agent: AgentWithExtras | null;
  entity: AgentEntityEnvelope | null | "pending";
};

const frame = (name: string) => `/fixture/agents-page/${name}`;

export const agentsPageStates: readonly AgentsPageState[] = [
  { id: "agents-page-loaded", width: 720, direction: "ltr", directory: frame("loaded"), agent: pageAgent(), entity: loadedEntity },
  { id: "agents-page-loading", width: 720, direction: "ltr", directory: frame("loading"), agent: pageAgent(), entity: "pending" },
  { id: "agents-page-load-failed", width: 720, direction: "ltr", directory: frame("load-failed"), agent: pageAgent(), entity: null },
  {
    id: "agents-page-runtime",
    width: 720,
    direction: "ltr",
    directory: frame("runtime"),
    agent: pageAgent({ description: "Provided by a plugin at runtime", system: "Runtime system prompt" }),
    entity: runtimeEntity,
  },
  { id: "agents-page-new", width: 720, direction: "ltr", directory: frame("new"), agent: null, entity: null },
  { id: "agents-page-narrow", width: 360, direction: "ltr", directory: frame("narrow"), agent: pageAgent(), entity: loadedEntity },
  { id: "agents-page-rtl", width: 720, direction: "rtl", directory: frame("rtl"), agent: pageAgent(), entity: loadedEntity },
];
