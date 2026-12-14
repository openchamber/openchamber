import { effect, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BrowserDeviceBar } from "../../src/ui/browser-device-bar";
import { browserDeviceBarStates, deviceBarLocale } from "../../src/ui/browser-device-bar.states";
import { probe } from "../probe";

function DeviceBarFrame({ state }: { state: (typeof browserDeviceBarStates)[number] }) {
  const { id, width, direction, props } = state;
  const viewport = signal(props.viewport);
  const scheme = signal(props.colorScheme);
  const recordViewport = probe(`${id}:viewport`);
  const recordScheme = probe(`${id}:scheme`);

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <BrowserDeviceBar
        {...props}
        testID={id}
        viewport={viewport()}
        colorScheme={scheme()}
        presetDefaultOpen={props.presetDefaultOpen && host.params.closed !== "true"}
        onViewportChange={(next) => {
          recordViewport();
          viewport.set(next);
        }}
        onColorSchemeChange={(next) => {
          recordScheme();
          scheme.set(next);
        }}
      />
    </View>
  );
}

export function BrowserDeviceBarFixture() {
  const ready = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  effect(() => {
    void showLocale(deviceBarLocale).then(() => ready.set(true));
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pb-[310px] text-foreground antialiased">
      {ready() ? browserDeviceBarStates.map((state) => <DeviceBarFrame state={state} />) : null}
    </View>
  );
}
