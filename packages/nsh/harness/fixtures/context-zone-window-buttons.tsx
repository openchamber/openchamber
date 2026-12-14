import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/ar.json";
import { ContextZoneWindowButtons } from "../../src/ui/context-zone-window-buttons";
import { contextZoneWindowButtonsLocale, contextZoneWindowButtonsStates } from "../../src/ui/context-zone-window-buttons.states";
import { probe } from "../probe";

function Row({ id, width, direction, props }: (typeof contextZoneWindowButtonsStates)[number]) {
  const expanded = signal(props.expanded);
  const toggle = probe(`${id}:expand`);
  return (
    <View testID={id} class="flex-row items-center" style={{ width, direction }}>
      <ContextZoneWindowButtons
        testID={id}
        expandable={props.expandable}
        expanded={expanded()}
        expandShortcut={host.params.shortcut === "default" ? undefined : host.params.shortcut === "custom" ? "F12, F11" : ""}
        onDetach={host.params.detach === "unavailable" ? undefined : probe(`${id}:detach`)}
        onToggleExpanded={() => {
          toggle();
          expanded.set(!expanded());
        }}
      />
    </View>
  );
}

export function ContextZoneWindowButtonsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ [contextZoneWindowButtonsLocale]: dictionary });
  setLocale(contextZoneWindowButtonsLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-12 bg-background px-40 pt-4 pb-16 text-foreground" style={{ direction: "ltr" }}>
      {contextZoneWindowButtonsStates.map((state) => <Row {...state} />)}
    </View>
  );
}
