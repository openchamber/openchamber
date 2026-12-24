import { host, signal, Text, View } from "nsh";
import type { Signal } from "nsh";
import { Input } from "nsh/base";

import type { AgentEntityEnvelope } from "@/stores/useAgentsStore";
import { AgentsPage, type AgentsPageDraft } from "../../src/ui/agents-page";
import { agentsPageStates, PAGE_AGENT_NAME, pageDraft } from "../../src/ui/agents-page.states";
import type { AgentsPageState } from "../../src/ui/agents-page.states";
import { probe } from "../probe";

const entityOf = (state: AgentsPageState) => (): Promise<AgentEntityEnvelope | null> => {
  const entity = state.entity;
  if (entity === "pending") return new Promise(() => undefined);
  return Promise.resolve(entity);
};

type Shared = {
  draft: Signal<AgentsPageDraft | null>;
  selected: Signal<string | null>;
  catalog: Signal<number>;
  hold: () => Promise<void>;
};

function StatePage(props: { state: AgentsPageState; shared: Shared }) {
  const state = props.state;
  const { draft, selected, catalog, hold } = props.shared;
  const agent = () => {
    catalog();
    return state.agent ? { ...state.agent, name: selected() ?? state.agent.name } : null;
  };
  return (
    <AgentsPage
      testID={state.id}
      selectedAgentName={selected()}
      selectedAgent={agent()}
      agents={state.agent ? [state.agent] : []}
      agentDraft={draft()}
      setAgentDraft={(next) => {
        probe(`${state.id}:setAgentDraft:${next ? next.name : "none"}`)();
        draft.set(next);
      }}
      setSelectedAgent={(name) => {
        probe(`${state.id}:setSelectedAgent:${name ?? "none"}`)();
        selected.set(name);
      }}
      settingsDirectory={state.directory}
      fetchAgentEntity={entityOf(state)}
      fetchAgentPermissions={() => Promise.resolve({ global: [], agent: [] })}
      loadMcpConfigs={() => Promise.resolve(true)}
      updateAgent={(name, config) => {
        probe(`${state.id}:updateAgent:${Object.keys(config).sort().join(",")}`)();
        probe(`${state.id}:updateAgent:${JSON.stringify({
          temperature: config.request?.body?.temperature ?? null,
          top_p: config.request?.body?.top_p ?? null,
          steps: config.steps ?? null,
          mode: config.mode ?? null,
        })}`)();
        probe(`${state.id}:write:${name}:${config.permissions ? JSON.stringify(config.permissions) : config.description}`)();
        probe(`${state.id}:write:${name}:description:${config.description}`)();
        probe(`${state.id}:write:${name}:system:${config.system}`)();
        return hold().then(() => ({ ok: true }));
      }}
      createAgent={(config) => {
        probe(`${state.id}:createAgent:${config.name}`)();
        return Promise.resolve({ ok: true });
      }}
    />
  );
}

export function AgentsPageFixture() {
  const waiting: (() => void)[] = [];
  const shared: Shared = {
    draft: signal<AgentsPageDraft | null>(pageDraft),
    selected: signal<string | null>(PAGE_AGENT_NAME),
    catalog: signal(0),
    hold: () => (host.params.write === "slow" ? new Promise((resolve) => waiting.push(() => resolve())) : Promise.resolve()),
  };
  const controls = [
    { name: "refetch", run: () => shared.catalog.update((count) => count + 1) },
    { name: "open-other", run: () => shared.selected.set("other") },
    { name: "release", run: () => waiting.shift()?.() },
  ];
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.controls ? controls.map(({ name, run }) => (
        <View testID={`agents-page-${name}`} role="button" onPress={run}><Text>{name}</Text></View>
      )) : null}
      {host.params.controls ? (
        <Input testID="agents-page-focus-other" accessibilityLabel="focus-other" value="" onFocus={() => shared.selected.set("other")} />
      ) : null}
      {agentsPageStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StatePage state={state} shared={shared} />
        </View>
      ))}
    </View>
  );
}
