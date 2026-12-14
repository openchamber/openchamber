import "../../src/host/install";

import { host, platform, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { StatusRowContainer } from "../../src/ui/status-row-container";
import {
  statusRowContainerConfig, statusRowContainerLocale, statusRowContainerStates,
} from "../../src/ui/status-row-container.states";
import type { StatusRowContainerState } from "../../src/ui/status-row-container.states";
import { probe } from "../probe";

function Frame({ state }: { state: StatusRowContainerState }) {
  const finished = signal(false);
  const { id, width, direction, props } = state;
  const record = probe(`background:${id}`);
  const backgroundWork = () => {
    record();
    finished.set(true);
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <StatusRowContainer
        testID={id}
        activeModel={props.activeModel}
        working={finished() ? undefined : props.working}
        backgroundWork={backgroundWork}
      />
    </View>
  );
}

export function StatusRowContainerFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useConfigStore.setState(statusRowContainerConfig);
  const ready = signal(false);
  void showLocale(statusRowContainerLocale).then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() && statusRowContainerStates.map((state) => <Frame state={state} />)}
    </View>
  );
}
