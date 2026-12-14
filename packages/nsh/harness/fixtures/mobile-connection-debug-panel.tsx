import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileConnectionDebugPanel } from "../../src/ui/mobile-connection-debug-panel";
import {
  debugFixtureText,
  laterDebugEntry,
  mobileConnectionDebugPanelLocale,
  mobileConnectionDebugPanelStates,
  type MobileConnectionDebugPanelState,
} from "../../src/ui/mobile-connection-debug-panel.states";
import { probe } from "../probe";

function PanelFrame({ state }: { state: MobileConnectionDebugPanelState }) {
  const { id, width, height, direction, entries, safeAreaInsets, copyFails } = state;
  const open = signal(true);
  const latest = debugFixtureText([...entries, laterDebugEntry]);
  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
      {open() ? (
        <MobileConnectionDebugPanel
          testID={id}
          entries={entries.map((entry) => debugFixtureText([entry]))}
          getDebugText={() => latest}
          safeAreaInsets={safeAreaInsets ?? { top: 0, bottom: 0 }}
          copyTextToClipboard={(text) => {
            probe(`${id}:copy`)();
            if (text === latest) probe(`${id}:copy-latest`)();
            return !copyFails;
          }}
          onClose={() => {
            probe(`${id}:close`)();
            open.set(false);
          }}
        />
      ) : null}
    </View>
  );
}

export function MobileConnectionDebugPanelFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(mobileConnectionDebugPanelLocale);
  const selected = host.params.case ?? host.params.state;
  const states = mobileConnectionDebugPanelStates.filter(({ id }) => !selected || id === selected);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === mobileConnectionDebugPanelLocale ? states.map((state) => <PanelFrame state={state} />) : null}
    </View>
  );
}
