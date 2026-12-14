import { host, platform, View } from "nsh";
import { useGuestsStore } from "@/lib/guests/store";

import { PluginPane } from "../../src/ui/plugin-pane";
import type { PluginPaneFrame } from "../../src/ui/plugin-pane";
import { PLUGIN_PANE_GUESTS, PLUGIN_PANE_READY_DOCUMENT, pluginPaneStates, type PluginPaneState } from "../../src/ui/plugin-pane.states";
import { probe } from "../probe";

const frameOf = (state: PluginPaneState): PluginPaneFrame | undefined => {
  if (state.frame === "error") return { src: "", status: "error", retry: probe(`${state.id}:retry`) };
  if (state.frame === "ready") return { src: "", srcDoc: PLUGIN_PANE_READY_DOCUMENT, status: "ready", retry: probe(`${state.id}:retry`) };
  return undefined;
};

export function PluginPaneFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const catalog = host.params.catalog === "loading" ? "loading" : "ready";
  useGuestsStore.setState({ status: catalog, guests: catalog === "ready" ? PLUGIN_PANE_GUESTS : [] });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {pluginPaneStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <PluginPane
            testID={state.id}
            mode={`plugin:${state.guestId}`}
            surface={state.surface}
            guestActive={state.guestActive}
            frame={frameOf(state)}
            onDismiss={probe(`${state.id}:dismiss`)}
          />
        </View>
      ))}
    </View>
  );
}
