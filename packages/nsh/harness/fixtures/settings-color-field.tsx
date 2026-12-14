import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { arabicColorFieldLabels, settingsColorFieldStates } from "../../src/ui/settings-color-field.states";
import { SettingsColorField } from "../../src/ui/settings-color-field";
import { probe } from "../probe";

function ColorFieldFrame({ state }: { state: (typeof settingsColorFieldStates)[number] }) {
  const { id, width, direction, disabled, props } = state;
  const value = signal(props.value);
  return (
    <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }} disabled={disabled}>
      <SettingsColorField
        {...props}
        value={value()}
        labels={direction === "rtl" ? arabicColorFieldLabels : {
          empty: t("settings.projects.appearance.colorNone"),
          swatch: (color) => t("settings.projects.appearance.colorSwatchAria", { color }),
          custom: t("settings.projects.appearance.colorCustomAria"),
          hex: t("settings.projects.appearance.colorHexAria"),
        }}
        onChange={(next) => {
          probe(`change:${id}`)();
          probe(`change:${id}:${next}`)();
          value.set(next);
        }}
        testID={id}
      />
    </View>
  );
}

export function SettingsColorFieldFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {settingsColorFieldStates.map((state) => <ColorFieldFrame state={state} />)}
    </View>
  );
}
