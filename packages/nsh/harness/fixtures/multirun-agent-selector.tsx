import { cleanup, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { AgentSelector } from "../../src/ui/multirun-agent-selector";
import {
  agentsForCatalog,
  multirunAgentSelectorCatalogStates,
  multirunAgentSelectorDefault,
  multirunAgentSelectorStates,
} from "../../src/ui/multirun-agent-selector.states";
import type { AgentSelectorCatalogState, AgentSelectorState } from "../../src/ui/multirun-agent-selector.states";
import { probe } from "../probe";

function AgentSelectorRow({ state }: { state: AgentSelectorState }) {
  const value = signal(state.props.value);
  return (
    <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
      <AgentSelector
        {...state.props}
        id={state.id}
        value={value()}
        onChange={(next) => {
          probe(`${state.id}:change:${next}`)();
          value.set(next);
        }}
      />
    </View>
  );
}

function CatalogFixture({ scenario }: { scenario?: AgentSelectorCatalogState }) {
  void showLocale("fr");
  const { agents, currentAgentName, loadAgents } = useConfigStore.getState();
  cleanup(() => useConfigStore.setState({ agents, currentAgentName, loadAgents }));
  useConfigStore.setState({
    agents: agentsForCatalog(scenario),
    currentAgentName: scenario === "fallback" ? "delegate" : multirunAgentSelectorDefault,
    loadAgents: async () => {
      probe("load-agents")();
      if (scenario === "loading") return new Promise<boolean>(() => undefined);
      return scenario !== "error";
    },
  });
  const states = scenario ? [multirunAgentSelectorCatalogStates[scenario]] : multirunAgentSelectorStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => <AgentSelectorRow state={state} />)}
    </View>
  );
}

export function AgentSelectorFixture() {
  return <CatalogFixture />;
}

export function AgentSelectorLoadingFixture() {
  return <CatalogFixture scenario="loading" />;
}

export function AgentSelectorEmptyFixture() {
  return <CatalogFixture scenario="empty" />;
}

export function AgentSelectorErrorFixture() {
  return <CatalogFixture scenario="error" />;
}

export function AgentSelectorFallbackFixture() {
  return <CatalogFixture scenario="fallback" />;
}

export function AgentSelectorSubagentsOnlyFixture() {
  return <CatalogFixture scenario="subagents-only" />;
}
