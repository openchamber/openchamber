import { host, signal, Storage, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { AgentsSidebar } from "../../src/ui/agents-sidebar";
import type { SidebarAgentActions } from "../../src/ui/agents-sidebar";
import { AGENTS_SIDEBAR_DIR, agentsSidebarStateOf, sidebarDisabledAgent } from "../../src/ui/agents-sidebar.states";

export function AgentsSidebarFixture() {
  const state = agentsSidebarStateOf(String(host.params.state ?? ""));
  if (state.locale) void showLocale(state.locale);
  const selected = signal(state.selected);
  const query = signal(state.query ?? "");
  const agents = signal(state.agents);
  const disabled = signal(state.disabled ? [{ ...sidebarDisabledAgent }] : []);
  const search = (next: string) => {
    query.set(next);
    if (host.params.refresh) agents.update((list) => list.map((agent) => ({ ...agent })));
  };
  const actions: SidebarAgentActions = {
    setSelectedAgent: (name) => { selected.set(name); void Storage.setItem("selected-agent", JSON.stringify(name)); },
    setAgentDraft: (draft) => { void Storage.setItem("agent-draft", JSON.stringify(draft)); },
    loadAgents: async () => true,
    loadDisabledAgents: async () => true,
    createAgent: async (config, directory) => {
      await Storage.setItem("agent-create", JSON.stringify({ name: config.name, scope: config.scope, directory }));
      return { ok: true };
    },
    deleteAgent: async (name, scope, directory) => {
      await Storage.setItem("agent-delete", JSON.stringify({ name, scope, directory }));
      agents.update((list) => list.filter((agent) => agent.name !== name));
      return { ok: true };
    },
    updateAgent: async (name, config, directory) => {
      await Storage.setItem("agent-update", JSON.stringify({ name, config, directory }));
      if (!config.disabled) disabled.update((entries) => entries.filter((agent) => agent.name !== name));
      return { ok: true };
    },
    fetchAgentEntity: async (name) => name === "review" ? { source: "md", scope: "project", path: "/project/.opencode/agents/Delivery/review.md", legacy: false, config: { description: "Review the current diff", mode: "subagent" } } : name === "hidden-custom" ? { source: "md", scope: "project", path: null, legacy: false, config: { hidden: true, system: "Stored instructions" } } : null,
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: 520, direction: state.direction }}>
      <AgentsSidebar testID={state.id} hasFinePointer={!state.coarse} query={query()} onQueryChange={search} selectedAgentName={selected()} directory={AGENTS_SIDEBAR_DIR} agents={agents()} disabledAgents={disabled()} actions={actions} />
    </View>
  );
}
