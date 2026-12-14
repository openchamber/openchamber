import { cleanup, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { MobileAgentButton } from "../../src/ui/mobile-agent-button";
import {
  mobileAgentButtonAuto,
  mobileAgentButtonEmpty,
  mobileAgentButtonRoster,
  mobileAgentButtonStates,
  type MobileAgentButtonState,
} from "../../src/ui/mobile-agent-button.states";
import { probe } from "../probe";

function AgentFrame({ id, width, direction, sessionAgentName, catalog, noSession, restingAgentColor }: MobileAgentButtonState) {
  const agentName = signal(sessionAgentName);
  const cycleAgent = probe(`${id}:onCycleAgent`);
  return (
    <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }} onFocusIn={probe(`${id}:focus`)}>
      <MobileAgentButton
        testID={id}
        className="px-0"
        currentSessionId={noSession ? null : id}
        sessionAgentName={agentName()}
        agentUnavailable={catalog === "missing" && agentName() !== "build"}
        restingAgentColor={agentName() === sessionAgentName ? restingAgentColor : undefined}
        onCycleAgent={() => {
          cycleAgent();
          agentName.set("build");
        }}
        onOpenAgentPanel={probe(`${id}:onOpenAgentPanel`)}
      />
    </View>
  );
}

function agentButtonFixture(states: readonly MobileAgentButtonState[], mode: "manual" | "empty" | "auto") {
  const config = useConfigStore.getState();
  cleanup(() => useConfigStore.setState(config));
  useConfigStore.setState({
    agents: mode === "empty" ? [] : mobileAgentButtonRoster,
    currentAgentName: undefined,
    currentProviderId: mode === "auto" ? "openchamber" : "",
    currentModelId: mode === "auto" ? "auto" : "",
  });
  void showLocale(mode === "manual" ? "ar" : "en");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => <AgentFrame {...state} />)}
    </View>
  );
}

export function MobileAgentButtonFixture() {
  return agentButtonFixture(mobileAgentButtonStates, "manual");
}

export function MobileAgentButtonEmptyFixture() {
  return agentButtonFixture([mobileAgentButtonEmpty], "empty");
}

export function MobileAgentButtonAutoFixture() {
  return agentButtonFixture([mobileAgentButtonAuto], "auto");
}
