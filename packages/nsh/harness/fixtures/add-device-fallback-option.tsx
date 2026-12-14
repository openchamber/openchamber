import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { AddDeviceFallbackOption } from "../../src/ui/add-device-fallback-option";
import { Button } from "../../src/ui/button";
import {
  addDeviceFallbackOptionFixtureLocale,
  addDeviceFallbackOptionStates,
} from "../../src/ui/add-device-fallback-option.states";
import type { AddDeviceFallbackOptionState } from "../../src/ui/add-device-fallback-option.states";
import { probe } from "../probe";

function OptionFrame({ state: { id, width, direction, props } }: { state: AddDeviceFallbackOptionState }) {
  const checked = signal(props.checked);
  const hasLanUrl = signal(props.hasLanUrl);
  const lifecycle = host.params.case === "add-device-fallback-option-change-availability";
  return (
    <View testID={`${id}-frame`} class="gap-1" style={{ width, direction }} onFocusIn={probe(`${id}:focus`)}>
      <AddDeviceFallbackOption
        {...props}
        testID={id}
        hasLanUrl={hasLanUrl()}
        checked={checked()}
        onChange={(next) => {
          checked.set(next);
          probe(`${id}:${next ? "on" : "off"}`)();
        }}
      />
      {lifecycle ? <Button testID={`${id}-toggle-lan`} size="xs" label="Toggle LAN address" onPress={() => hasLanUrl.set(!hasLanUrl())} /> : null}
    </View>
  );
}

export function AddDeviceFallbackOptionFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(addDeviceFallbackOptionFixtureLocale);
  const states = host.params.case === "add-device-fallback-option-change-availability"
    ? addDeviceFallbackOptionStates.filter(({ id }) => id === "add-device-fallback-option-relay-only")
    : addDeviceFallbackOptionStates;

  return () => locale() === addDeviceFallbackOptionFixtureLocale && (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <OptionFrame state={state} />)}
    </View>
  );
}
