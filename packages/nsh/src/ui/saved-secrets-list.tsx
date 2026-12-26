import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_FIELD_LABEL_CLASS, SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";

export type SavedSecretsListProps = {
  names: string[];
  disabled: boolean;
  onRemove: (name: string) => void;
  testID?: string;
};

export function SavedSecretsList(props: SavedSecretsListProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => props.names.length === 0 ? null : (
    <View testID={props.testID} class="gap-2">
      <View class="flex-row items-center gap-1.5">
        <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.environment.secrets.label")}</Text>
        <SettingsInfoHint testID={id("hint")} triggerTestID={id("hint")}>{t("settings.environment.secrets.info")}</SettingsInfoHint>
      </View>
      <View testID={id("list")} role="list" class="w-full max-w-[512px] gap-1">
        {props.names.map((name, index) => (
          <View testID={id(`row-${index}`)} class="min-h-8 flex-row items-center gap-2">
            <Text class="min-w-0 shrink truncate font-mono text-[12px] leading-[16px] text-foreground">{name}</Text>
            <View class="ms-auto shrink-0" tooltip={rowTooltip(props.disabled ? undefined : t("settings.environment.editor.remove"))}>
              <Button
                testID={id(`remove-${index}`)}
                variant="ghost"
                size="xs"
                onPress={() => props.onRemove(name)}
                disabled={props.disabled}
                class={`${SETTINGS_ICON_BUTTON_CLASS} focus-visible:bg-interactive-hover`}
                accessibilityLabel={t("settings.environment.editor.removeAria", { name })}
              >
                <Icon name="delete-bin" />
              </Button>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
