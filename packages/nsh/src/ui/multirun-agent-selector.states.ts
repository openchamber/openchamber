import type { Agent } from "@/lib/opencode/model";

const agent = (name: string, mode: Agent["mode"], displayName = name, hidden = false): Agent => ({
  id: name,
  name,
  displayName,
  mode,
  hidden,
  request: { settings: {}, headers: {}, body: {} },
  permissions: [],
});

export const multirunAgentSelectorAgents = [
  agent("build", "primary"),
  agent("plan", "all"),
  agent("review", "primary", "Analyse approfondie des changements et validation des résultats"),
  agent("delegate", "subagent"),
  agent("internal", "primary", "Internal reviewer", true),
];

export const multirunAgentSelectorDefault = " plan ";

export type AgentSelectorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    value: string;
    className?: string;
    disabled?: boolean;
    portalToBody?: boolean;
  };
};

export const multirunAgentSelectorStates: readonly AgentSelectorState[] = [
  { id: "multirun-agent-selector-base", width: 320, direction: "ltr", props: { value: "build", className: "w-fit" } },
  { id: "multirun-agent-selector-disabled", width: 320, direction: "ltr", props: { value: "plan", disabled: true } },
  { id: "multirun-agent-selector-placeholder", width: 320, direction: "ltr", props: { value: "  ", disabled: true } },
  { id: "multirun-agent-selector-unavailable", width: 320, direction: "ltr", props: { value: "retired-agent", disabled: true } },
  { id: "multirun-agent-selector-default", width: 320, direction: "ltr", props: { value: "" } },
  { id: "multirun-agent-selector-padded", width: 320, direction: "ltr", props: { value: " build " } },
  { id: "multirun-agent-selector-long", width: 320, direction: "ltr", props: { value: "review" } },
  { id: "multirun-agent-selector-narrow", width: 160, direction: "ltr", props: { value: "review" } },
  { id: "multirun-agent-selector-rtl", width: 320, direction: "rtl", props: { value: "plan", portalToBody: true } },
];

export const multirunAgentSelectorCatalogStates = {
  loading: { id: "multirun-agent-selector-loading", width: 320, direction: "ltr", props: { value: "" } },
  empty: { id: "multirun-agent-selector-empty", width: 320, direction: "ltr", props: { value: "" } },
  error: { id: "multirun-agent-selector-error", width: 320, direction: "ltr", props: { value: "" } },
  fallback: { id: "multirun-agent-selector-fallback", width: 320, direction: "ltr", props: { value: "delegate" } },
  "subagents-only": { id: "multirun-agent-selector-subagents-only", width: 320, direction: "ltr", props: { value: "" } },
} satisfies Record<string, AgentSelectorState>;

export type AgentSelectorCatalogState = keyof typeof multirunAgentSelectorCatalogStates;

export function agentsForCatalog(scenario?: AgentSelectorCatalogState) {
  if (scenario === "subagents-only") return multirunAgentSelectorAgents.filter((entry) => entry.mode === "subagent");
  return scenario === undefined || scenario === "fallback" ? multirunAgentSelectorAgents : [];
}
