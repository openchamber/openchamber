import { host, platform, View } from "nsh";

import { DesktopInstanceMenu } from "../../src/ui/desktop-instance-menu";
import { DESKTOP_INSTANCE_TRIGGER_CLASS, desktopInstanceMenuStates } from "../../src/ui/desktop-instance-menu.states";
import { probe } from "../probe";

export function DesktopInstanceMenuFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const remote = host.params.remote === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {desktopInstanceMenuStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <DesktopInstanceMenu
            testID={state.id}
            class={DESKTOP_INSTANCE_TRIGGER_CLASS}
            isDesktopShell={state.desktop}
            resolveCurrentInstance={() => Promise.resolve(remote ? { label: "build-box", isLocal: false } : { label: "Local", isLocal: true })}
            checkRemoteUpdate={() => {
              probe(`${state.id}:checkRemoteUpdate`)();
              return Promise.resolve({ available: true, version: "1.9.1", currentVersion: "1.9.0" });
            }}
          />
        </View>
      ))}
    </View>
  );
}
