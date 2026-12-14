import type { SidebarAgent } from "./agents-sidebar";

export const AGENTS_SIDEBAR_DIR = "/project";
const builtIn: SidebarAgent = { id: "build", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [], name: "build", displayName: "Build", description: "Build project changes", mode: "primary", native: true, builtIn: true, isHidden: false, manageable: true };
const custom: SidebarAgent = { ...builtIn, id: "review", name: "review", displayName: "Review", mode: "subagent", description: "Review the current diff", native: false, builtIn: false, scope: "project", group: "Delivery" };
const ungrouped: SidebarAgent = { ...custom, id: "docs", name: "docs", displayName: "Docs", mode: "all", group: undefined, description: "Update the public documentation", scope: "user" };
const hidden: SidebarAgent = { ...custom, id: "internal", name: "internal", displayName: "Internal", native: true, builtIn: true, isHidden: true, manageable: false, hidden: true };
const hiddenCustom: SidebarAgent = { ...custom, id: "hidden-custom", name: "hidden-custom", displayName: "Hidden custom", hidden: true, isHidden: true };
const hiddenUnknown: SidebarAgent = { ...hidden, id: "hidden-unknown", name: "hidden-unknown", displayName: "Hidden unknown", native: undefined, builtIn: false };
export const sidebarDisabledAgent = { name: "older", scope: "user", path: null, description: "An older agent" } as const;
export type AgentsSidebarState = { id: string; width: number; direction: "ltr" | "rtl"; agents: SidebarAgent[]; selected: string | null; disabled?: boolean; query?: string; locale?: "uk"; coarse?: boolean };
const base: AgentsSidebarState = { id: "agents-mixed", width: 320, direction: "ltr", agents: [builtIn, custom, ungrouped, hidden], selected: custom.name, disabled: true };
export const agentsSidebarStates: readonly AgentsSidebarState[] = [
  base,
  { ...base, id: "agents-empty", agents: [], disabled: false, selected: null },
  { ...base, id: "agents-disabled-only", agents: [], selected: null },
  { ...base, id: "agents-hidden-custom", agents: [builtIn, hidden, hiddenUnknown, hiddenCustom], selected: hiddenCustom.name, disabled: false },
  { ...base, id: "agents-primary-only", agents: [builtIn], disabled: false, selected: builtIn.name },
  { ...base, id: "agents-no-matches", query: "absent" },
  { ...base, id: "agents-filtered", query: "diff" },
  { ...base, id: "agents-coarse", coarse: true },
  { ...base, id: "agents-narrow", width: 220 },
  { ...base, id: "agents-rtl", direction: "rtl" },
  { ...base, id: "agents-uk", locale: "uk" },
];
export const agentsSidebarStateOf = (id: string | null) => agentsSidebarStates.find((state) => state.id === id) ?? base;
