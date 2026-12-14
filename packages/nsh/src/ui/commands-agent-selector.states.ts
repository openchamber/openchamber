import type { Agent } from "@/lib/opencode/model";

export const agentSelectorPrefix = "commands-agent-selector";
export const deviceSwitchID = `${agentSelectorPrefix}-device`;
export const defaultStateID = `${agentSelectorPrefix}-base`;
export const activeDirectory = "/commands-agent-selector/active";
export const planColor = "#a46bca";

function agent(name: string, displayName = name, hidden = false): Agent {
  return { id: name, name, displayName, hidden, mode: "primary", permissions: [], request: { settings: {}, headers: {}, body: {} } };
}

const legacyHidden = { ...agent("legacy-internal", "Legacy internal"), options: { hidden: true } };
export const standardAgents: Agent[] = [
  agent("build"),
  { ...agent("plan"), color: planColor },
  agent("internal", "Internal", true),
  legacyHidden,
];
const longAgents = [agent("build", "A very long agent name for reviewing changes across multiple project directories"), ...standardAgents.slice(1)];
const translatedAgents = [agent("build", "مراجعة تغييرات المشروع"), ...standardAgents.slice(1)];

export type AgentSelectorState = {
  id: string;
  directory: string;
  width: number;
  direction: "ltr" | "rtl";
  agentName: string;
  agents: Agent[];
  ready: boolean;
  unavailable?: boolean;
  mobile?: boolean;
  open?: boolean;
  localized?: boolean;
  filter?: (agent: Agent) => boolean;
  dropdownPortalToBody?: boolean;
};

function state(name: string, props: Partial<AgentSelectorState> = {}): AgentSelectorState {
  const id = `${agentSelectorPrefix}-${name}`;
  return {
    id,
    directory: `/commands-agent-selector/${name}`,
    width: 320,
    direction: "ltr",
    agentName: "",
    agents: standardAgents,
    ready: true,
    ...props,
  };
}

export const agentSelectorStates = [
  state("base", { agentName: "build" }),
  state("none"),
  state("empty", { agents: [] }),
  state("filtered", { agentName: "plan", filter: (option) => option.name === "build" }),
  state("unknown", { agentName: "renamed-agent" }),
  state("loading", { ready: false, agents: [] }),
  state("loading-selected", { ready: false, agentName: "build" }),
  state("unavailable", { ready: false, agents: [], unavailable: true }),
  state("unavailable-selected", { ready: false, agentName: "build", unavailable: true }),
  state("narrow", { width: 160, agentName: "build", agents: longAgents }),
  state("rtl", { direction: "rtl", agentName: "build", agents: translatedAgents }),
  state("localized", { direction: "rtl", localized: true }),
  state("menu-open", { agentName: "build", open: true, dropdownPortalToBody: true }),
  state("mobile-base", { width: 240, mobile: true, agentName: "build" }),
  state("mobile-none", { width: 240, mobile: true }),
  state("mobile-empty", { width: 240, mobile: true, agents: [] }),
  state("mobile-loading", { width: 240, mobile: true, ready: false, agents: [] }),
  state("mobile-loading-selected", { width: 240, mobile: true, ready: false, agentName: "build" }),
  state("mobile-unavailable", { width: 240, mobile: true, ready: false, agents: [], unavailable: true }),
  state("mobile-unavailable-selected", { width: 240, mobile: true, ready: false, agentName: "build", unavailable: true }),
  state("mobile-sheet-open", { width: 240, mobile: true, agentName: "build", open: true }),
];

export function selectorFixtureStates(requested: string | undefined, mobile: boolean) {
  const state = agentSelectorStates.find(({ id }) => id === requested);
  return state ? [state] : agentSelectorStates.filter((entry) => Boolean(entry.mobile) === mobile && !entry.open && !entry.localized);
}
