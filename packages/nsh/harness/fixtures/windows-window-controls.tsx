import { cleanup, effect, host, platform, signal, Text, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { WindowsWindowControls } from "../../src/ui/windows-window-controls";
import { windowsWindowControlsStates } from "../../src/ui/windows-window-controls.states";
import type { WindowsWindowControlsState } from "../../src/ui/windows-window-controls.states";
import { probe } from "../probe";

function WindowControlsFrame(props: { state: WindowsWindowControlsState; externalMaximized?: boolean }) {
  const { id, width, direction, props: initial } = props.state;
  const maximized = signal(initial.isMaximized);
  effect(() => {
    const next = props.externalMaximized;
    if (next !== undefined) maximized.set(next);
  });
  return (
    <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
      <WindowsWindowControls
        {...initial}
        testID={id}
        isMaximized={maximized()}
        onActivate={(action) => {
          probe(`${id}:${action}`)();
          if (action === "maximize") maximized.set(!maximized());
        }}
      />
    </View>
  );
}

function WindowsWindowControlsFrames({ style }: { style: WindowsWindowControlsState["style"] }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const previousStyle = useUIStore.getState().desktopWindowControlsStyle;
  const externalMaximized = signal<boolean | undefined>(undefined);
  useUIStore.setState({ desktopWindowControlsStyle: style });
  cleanup(() => useUIStore.setState({ desktopWindowControlsStyle: previousStyle }));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {windowsWindowControlsStates.filter((state) => state.style === style).map((state) => (
        <WindowControlsFrame state={state} externalMaximized={externalMaximized()} />
      ))}
      {host.params.state === "external-maximize" ? (
        <View role="button" testID="windows-window-controls-external-maximize" onPress={() => externalMaximized.set(true)}>
          <Text>Maximize from host</Text>
        </View>
      ) : null}
    </View>
  );
}

export function WindowsWindowControlsFixture() {
  return <WindowsWindowControlsFrames style="classic" />;
}

export function WindowsWindowControlsTrafficFixture() {
  void showLocale("ar");
  return () => locale() === "ar" ? <WindowsWindowControlsFrames style="traffic-lights" /> : null;
}
