import { Text, View, host } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { TunnelSettings } from "../../src/ui/tunnel-settings";
import { fixtureTunnelHost, tunnelFixtureGate, tunnelFixtureId, tunnelSettingsStates } from "../../src/ui/tunnel-settings.states";
import type { TunnelFixtureState } from "../../src/ui/tunnel-settings.states";
import fixtureQr from "../../units/tunnel-settings/fixture-qr.png";
import { probe } from "../probe";

function Frame(props: { state: TunnelFixtureState }) {
  const state = props.state;
  const id = tunnelFixtureId(state.name);
  const recovery = tunnelFixtureGate();
  const runtime = fixtureTunnelHost(state, (payload) => {
    if (payload.tunnelMode && Object.keys(payload).length === 1) probe(`${id}:mode:${payload.tunnelMode}`)();
    if (Object.hasOwn(payload, "managedRemoteTunnelPresets")) probe(`${id}:presets-written`)();
  }, state.waitForRecovery ? recovery.promise : undefined);
  return (
    <View testID={`${id}-frame`} class="@container" style={{ width: state.short ? 350 : 640, direction: state.rtl ? "rtl" : "ltr" }}>
      {state.waitForRecovery ? <Button testID={`${id}-recover`} label="Release response" onPress={recovery.release} /> : null}
      <TunnelSettings testID={id} host={runtime} generateQr={async () => fixtureQr} pickConfigPath={async () => "/work/picked.yaml"} />
    </View>
  );
}

export function TunnelSettingsFixture() {
  const selected = host.params.state;
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      <Button testID="tunnel-settings-use-arabic" onPress={() => void showLocale("ar")}><Text>العربية</Text></Button>
      {tunnelSettingsStates.filter((state) => !selected || state.name === selected).map((state) => <Frame state={state} />)}
    </View>
  );
}
