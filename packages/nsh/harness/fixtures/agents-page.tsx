import { signal, View } from "nsh";
import type { Signal } from "nsh";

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

type Shared = { draft: Signal<AgentsPageDraft | null>; selected: Signal<string | null> };

function StatePage(props: { state: AgentsPageState; shared: Shared }) {
  const state = props.state;
  const { draft, selected } = props.shared;
  return (
    <AgentsPage
      testID={state.id}
      selectedAgentName={selected()}
      selectedAgent={state.agent}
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
        return Promise.resolve({ ok: true });
      }}
      createAgent={(config) => {
        probe(`${state.id}:createAgent:${config.name}`)();
        return Promise.resolve({ ok: true });
      }}
    />
  );
}

export function AgentsPageFixture() {
  const shared: Shared = { draft: signal<AgentsPageDraft | null>(pageDraft), selected: signal<string | null>(PAGE_AGENT_NAME) };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {agentsPageStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StatePage state={state} shared={shared} />
        </View>
      ))}
    </View>
  );
}
