import { cleanup, signal, View } from "nsh";

import { createWebAPIs } from "@web/api";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { openSessionFromToast } from "@/sync/session-navigation";

import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { VSCodeApp } from "../../src/ui/vs-code-app";
import { closeFailure, sessionId, vsCodeAppStates, type VSCodeAppState } from "../../src/ui/vs-code-app.states";
import { probe } from "../probe";

function Fixture({ state }: { state: VSCodeAppState }) {
  bridgeI18n();
  const previousConfig = useConfigStore.getState().loadSessionDefaults;
  const previousOpen = useUIStore.getState().isSettingsDialogOpen;
  useConfigStore.setState({ loadSessionDefaults: async () => { probe("session-defaults")(); return true; } });
  cleanup(() => {
    useConfigStore.setState({ loadSessionDefaults: previousConfig });
    useUIStore.getState().setSettingsDialogOpen(previousOpen);
  });
  const ready = signal(!state.rtl);
  if (state.rtl) {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((loaded) => { if (active) ready.set(loaded); });
    cleanup(() => { active = false; applyLocale(previous); });
  }
  const apis: RuntimeAPIs = {
    ...createWebAPIs(),
    runtime: { platform: "vscode", isVSCode: true, isDesktop: false, label: "VS Code Extension" },
    vscode: state.missingActions ? undefined : {
      executeCommand: async (command, ...args) => {
        probe([command, ...args].join(":"))();
        if (state.failReady && command === "openchamber.settingsReady") throw new Error(closeFailure);
      },
      openExternalUrl: async () => {},
    },
  };
  return (
    <View testID="fixture" class="items-start">
      {state.panelType === "settings" ? (
        <View class="flex-row gap-2">
          <Button label="Close through settings state" testID={`${state.id}-close-state`} onPress={() => useUIStore.getState().setSettingsDialogOpen(false)} />
          <Button label="Open the session from a toast" testID={`${state.id}-open-session`} onPress={() => openSessionFromToast(sessionId, state.workspace ?? "")} />
        </View>
      ) : null}
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: 620, direction: state.rtl ? "rtl" : "ltr" }}>
        {() => ready() ? (
          <VSCodeApp apis={apis} panelType={state.panelType} currentDirectory={state.workspace} screenWidth={state.width} testID={state.id}
            mountRuntime={({ pollGlobalSessions }) => { probe(`global-polling:${pollGlobalSessions}`)(); }}
            mountSettingsShortcuts={probe("mount-settings-shortcuts")}
            mountChatListeners={() => { probe("mount-chat-listeners")(); }}
            refreshSourceControl={probe("refresh-source-control")}
            renderSync={({ directory, children }) => { probe(`sync-directory:${directory}`)(); return children(); }}
          />
        ) : null}
      </View>
    </View>
  );
}

export function VSCodeAppFixture() {
  return <Fixture state={vsCodeAppStates[0]} />;
}

export const vsCodeAppFixtures = vsCodeAppStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
