import { host, signal, Text, token, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { AgentSelector } from "../../src/ui/commands-agent-selector";
import {
  activeDirectory,
  agentSelectorStates,
  defaultStateID,
  deviceSwitchID,
  planColor,
  selectorFixtureStates,
  standardAgents,
} from "../../src/ui/commands-agent-selector.states";
import type { AgentSelectorState } from "../../src/ui/commands-agent-selector.states";
import { probe } from "../probe";

function StateFrame(props: { state: AgentSelectorState }) {
  const { state } = props;
  const name = signal(state.agentName);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <AgentSelector
        testID={state.id}
        agentName={name()}
        directory={state.directory}
        defaultOpen={state.open}
        dropdownPortalToBody={state.dropdownPortalToBody}
        filter={state.filter}
        deviceIsMobile={state.mobile ?? false}
        worktreeSetupFailed={state.unavailable}
        getAgentColor={(agent) => agent === "plan"
          ? { color: planColor, restingColor: `color-mix(in oklab, ${planColor} 55%, ${token("muted-foreground")})` }
          : undefined}
        onChange={(next) => {
          probe(`${state.id}:onChange:${next}`)();
          name.set(next);
        }}
      />
    </View>
  );
}

export function CommandsAgentSelectorFixture() {
  const requested = agentSelectorStates.find(({ id }) => id !== defaultStateID && id === host.params.state);
  const mobile = signal(false);
  if (requested?.localized) void showLocale("ar");
  const config = useConfigStore.getState();
  useConfigStore.setState({
    activeDirectoryKey: activeDirectory,
    agents: standardAgents,
    agentsLoaded: true,
    directoryScoped: Object.fromEntries(agentSelectorStates.map((state) => [
      state.directory, { ...config, agents: state.agents, agentsLoaded: state.ready },
    ])),
    loadAgents: async () => true,
  });
  return (
    <View testID="fixture" class="self-start w-[480px] items-start gap-3 bg-background p-4 text-foreground">
      {selectorFixtureStates(requested?.id, mobile()).map((state) => <StateFrame state={state} />)}
      {requested ? null : (
        <View testID={deviceSwitchID} role="button" onPress={() => mobile.set(!mobile())} class="h-8 justify-center">
          <Text class="text-[12.5px] leading-[18px]">{mobile() ? "Desktop" : "Mobile"}</Text>
        </View>
      )}
    </View>
  );
}
