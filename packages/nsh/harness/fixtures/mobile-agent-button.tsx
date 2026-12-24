import { cleanup, colorScheme, View } from "nsh";

import { getDefaultTheme } from "@/lib/theme/themes";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";

import { restingColor } from "../../src/app/composer/model-picker-host";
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

function AgentFrame({ id, width, direction, sessionAgentName, catalog, noSession, agentColor }: MobileAgentButtonState) {
  const agentName = () => useSelectionStore((state) => state.getSessionAgentSelection(id));
  const cycleAgent = probe(`${id}:onCycleAgent`);
  return (
    <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }} onFocusIn={probe(`${id}:focus`)}>
      <MobileAgentButton
        testID={id}
        className="px-0"
        currentSessionId={noSession ? null : id}
        directory={catalog === "pending" ? "/pending" : "/ready"}
        restingAgentColor={agentColor && agentName() === sessionAgentName ? restingColor(agentColor, getDefaultTheme(colorScheme() === "dark")) : undefined}
        onCycleAgent={() => {
          cycleAgent();
          useSelectionStore.getState().saveSessionAgentSelection(id, "build");
        }}
        onOpenAgentPanel={probe(`${id}:onOpenAgentPanel`)}
      />
    </View>
  );
}

function agentButtonFixture(states: readonly MobileAgentButtonState[], mode: "manual" | "empty" | "auto") {
  const config = useConfigStore.getState();
  const selection = useSelectionStore.getState();
  cleanup(() => { useConfigStore.setState(config); useSelectionStore.setState(selection); });
  useConfigStore.setState({
    agents: mode === "empty" ? [] : mobileAgentButtonRoster,
    agentsLoaded: true,
    activeDirectoryKey: "/ready",
    directoryScoped: {},
    currentAgentName: undefined,
    currentProviderId: mode === "auto" ? "openchamber" : "",
    currentModelId: mode === "auto" ? "auto" : "",
  });
  useSelectionStore.setState({
    sessionAgentSelections: new Map(states.flatMap(({ id, sessionAgentName }) => sessionAgentName ? [[id, sessionAgentName] as const] : [])),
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
