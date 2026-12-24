import { host, platform, signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { DesktopServerSection } from "../../src/ui/desktop-server-settings";
import { desktopServerSettingsStates } from "../../src/ui/desktop-server-settings.states";
import type { DesktopServerSettingsState } from "../../src/ui/desktop-server-settings.states";
import { probe } from "../probe";

function Frame({ state }: { state: DesktopServerSettingsState }) {
  const pending = host.params.case === "desktop-server-settings-restarting";
  const actions = pending ? "pending" : host.params.actions;
  const status = signal(state.status);
  let finish: (() => void) | undefined;
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <DesktopServerSection
        testID={state.id}
        service={{
          status: status(),
          loaded: state.loaded,
          refresh: async () => {
            probe(`${state.id}:refresh`)();
            if (actions === "refresh-fails") throw new Error("offline");
          },
        }}
        launchAtLogin={<Text testID={`${state.id}-launch-at-login`} class="self-start">Launch at login</Text>}
        onSetKeepServerRunning={actions ? async (enabled) => {
          probe(`${state.id}:keep:${enabled}`)();
          const current = status();
          if (current && actions === "ok") status.set({ ...current, keepRunning: enabled });
          return actions === "ok";
        } : undefined}
        onRestartServer={actions ? async () => {
          probe(`${state.id}:restart`)();
          if (actions === "pending") await new Promise<void>((resolve) => { finish = resolve; });
          return actions === "ok" || actions === "pending" || actions === "refresh-fails";
        } : undefined}
        onQuitAndStopServer={async () => probe(`${state.id}:quit`)()}
      />
      {pending ? <Button testID={`${state.id}-resolve`} size="xs" label="Finish restart" onPress={() => finish?.()} /> : null}
    </View>
  );
}

export function DesktopServerSectionFixture() {
  const pending = host.params.case === "desktop-server-settings-restarting";
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {desktopServerSettingsStates.filter(({ id }) => !pending || id === "desktop-server-settings-running").map((state) => <Frame state={state} />)}
    </View>
  );
}
