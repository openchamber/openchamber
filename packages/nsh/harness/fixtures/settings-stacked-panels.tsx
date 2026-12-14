import { host, platform, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Button, Input } from "nsh/base";

import { t } from "../../src/lib/i18n";
import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { SettingsStackedPanels } from "../../src/ui/settings-stacked-panels";
import type { SettingsStackedPanelsProps } from "../../src/ui/settings-stacked-panels";
import {
  buttonClass, descriptionClass, descriptionKey, fieldClass, interactiveButtonClass, panelClass, settingsStackedPanelsStates, stackClass,
  type SettingsPanelKey, type SettingsStackedPanelsState,
} from "../../src/ui/settings-stacked-panels.states";
import { probe } from "../probe";

function Frame({ state }: { state: SettingsStackedPanelsState }) {
  const { id, width, direction, focusOnShow, switchable, empty } = state;
  const active = signal(state.active);
  const fields: Partial<Record<SettingsPanelKey, InputRef>> = {};
  const pairingLabel = t("settings.machines.add.pairing");
  const addressLabel = t("settings.machines.add.password");
  const addLabel = t("settings.machines.add.submit");
  const shownID = (key: SettingsPanelKey, part: string) => active() === key ? `${id}-${part}` : undefined;
  const panels: SettingsStackedPanelsProps<SettingsPanelKey>["panels"] = empty ? [] : [
    ["pairing", () => (
      <View testID={shownID("pairing", "pairing-panel")} class={panelClass}>
        <Input
          ref={(field) => { fields.pairing = field; }}
          testID={shownID("pairing", "pairing-field")}
          role="textbox"
          accessibilityLabel={pairingLabel}
          class={fieldClass}
          onFocus={probe(`${id}-pairing-focus`)}
        />
        <Button testID={shownID("pairing", "pairing-add")} class={interactiveButtonClass} accessibilityLabel={addLabel} onPress={probe(`${id}-pairing-add`)}>
          <Text>{addLabel}</Text>
        </Button>
      </View>
    )],
    ["password", () => (
      <View testID={shownID("password", "password-panel")} class={panelClass}>
        <Text testID={shownID("password", "description")} class={descriptionClass}>
          {direction === "rtl" ? arabic[descriptionKey] : t(descriptionKey)}
        </Text>
        <Input testID={shownID("password", "address-field")} role="textbox" accessibilityLabel={addressLabel} class={fieldClass} disabled />
        <Input
          ref={(field) => { fields.password = field; }}
          testID={shownID("password", "password-field")}
          role="textbox"
          accessibilityLabel={t("settings.machines.add.passwordLabel")}
          class={fieldClass}
          multiline
          scrollbar={false}
          onFocus={probe(`${id}-password-focus`)}
        />
        <Button testID={shownID("password", "password-add")} class={`${buttonClass} opacity-50`} accessibilityLabel={addLabel} disabled onPress={probe(`${id}-password-add`)}>
          <Text>{addLabel}</Text>
        </Button>
      </View>
    )],
  ];

  const choose = (key: SettingsPanelKey) => {
    probe(`${id}-show-${key}`)();
    active.set(key);
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }} class="gap-2">
      {switchable ? (
        <View class="flex-row items-start gap-2">
          <Button testID={`${id}-show-pairing`} class={`${interactiveButtonClass} w-28`} accessibilityLabel={pairingLabel} onPress={() => choose("pairing")}>
            <Text>{pairingLabel}</Text>
          </Button>
          <Button testID={`${id}-show-password`} class={`${interactiveButtonClass} w-28`} accessibilityLabel={addressLabel} onPress={() => choose("password")}>
            <Text>{addressLabel}</Text>
          </Button>
        </View>
      ) : null}
      <SettingsStackedPanels testID={id} className={stackClass} active={active()} panels={panels} focusOnShow={focusOnShow} focusTarget={(key) => fields[key]} />
    </View>
  );
}

export function SettingsStackedPanelsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="items-start gap-3">
        {settingsStackedPanelsStates.slice(0, 3).map((state) => <Frame state={state} />)}
      </View>
      <View class="items-start gap-3">
        {settingsStackedPanelsStates.slice(3).map((state) => <Frame state={state} />)}
      </View>
    </View>
  );
}
