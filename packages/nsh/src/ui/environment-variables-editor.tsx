import { signal, Text, untracked, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";

export type EnvironmentVariablesEditorProps = {
  names: string[];
  disabled?: boolean;
  onSet: (name: string, value: string) => Promise<boolean>;
  onRemove: (name: string) => Promise<boolean>;
  environmentVariableNamePattern?: RegExp;
  testID?: string;
};

const NAME_PLACEHOLDER = "NAME";
const ENVIRONMENT_VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function EnvironmentVariablesEditor(props: EnvironmentVariablesEditorProps) {
  const newName = signal("");
  const newValue = signal("");
  const replacing = signal<string | null>(null);
  const replacementValue = signal("");
  const busy = signal(false);

  const trimmedName = () => newName().trim();
  const namePattern = () => props.environmentVariableNamePattern ?? ENVIRONMENT_VARIABLE_NAME_PATTERN;
  const nameInvalid = () => trimmedName().length > 0 && !namePattern().test(trimmedName());
  const controlsDisabled = () => props.disabled === true || busy();

  const run = async (action: () => Promise<boolean>): Promise<boolean> => {
    busy.set(true);
    try {
      return await action();
    } finally {
      busy.set(false);
    }
  };

  const handleAdd = async () => {
    const name = trimmedName();
    if (!name || nameInvalid()) return;
    if (await run(() => props.onSet(name, newValue()))) {
      newName.set("");
      newValue.set("");
    }
  };

  const handleReplace = async (name: string) => {
    if (await run(() => props.onSet(name, replacementValue()))) {
      replacing.set(null);
      replacementValue.set("");
    }
  };

  const cancelReplace = () => {
    replacing.set(null);
    replacementValue.set("");
  };

  return (
    <View testID={props.testID} class="gap-3">
      <If when={props.names.length === 0}>
        <Text testID={sub(props.testID, "empty")} class={SETTINGS_HELPER_CLASS}>{t("settings.environment.editor.empty")}</Text>
      </If>
      <If when={!(props.names.length === 0)}>
        <View testID={sub(props.testID, "list")} class="w-full max-w-[32rem] gap-1">
          <Each of={props.names} key={(name) => name}>{(item) => {
            const name = untracked(item);
            const rowID = sub(props.testID, `row-${name}`);
            return (
              <View testID={rowID} class="min-h-8 flex-row flex-wrap items-center gap-2">
                <Text testID={sub(rowID, "label")} class="min-w-0 truncate font-mono text-[12px] leading-[16px] text-foreground">{name}</Text>
                <If when={replacing() === name}>
                  <View class="min-w-0 flex-1 flex-row items-center gap-2">
                    <Input
                      testID={sub(rowID, "new-value")}
                      masked
                      autoFocus
                      value={replacementValue()}
                      onChange={(next) => replacementValue.set(next)}
                      onSubmit={() => void handleReplace(name)}
                      placeholder={t("settings.environment.editor.newValuePlaceholder")}
                      label={t("settings.environment.editor.newValueAria", { name })}
                      disabled={controlsDisabled()}
                      class="h-8 min-w-0 max-w-[16rem] flex-1"
                      inputClass="font-mono text-[12px]"
                    />
                    <Button
                      testID={sub(rowID, "save")}
                      size="xs"
                      disabled={controlsDisabled()}
                      class="shrink-0 font-normal"
                      onPress={() => void handleReplace(name)}
                      label={t("settings.environment.editor.save")}
                    />
                    <Button
                      testID={sub(rowID, "cancel")}
                      variant="ghost"
                      size="xs"
                      disabled={busy()}
                      class="shrink-0 font-normal"
                      onPress={cancelReplace}
                      label={t("settings.common.actions.cancel")}
                    />
                  </View>
                </If>
                <If when={!(replacing() === name)}>
                  <View class="ms-auto shrink-0 flex-row items-center gap-1">
                    <Button
                      testID={sub(rowID, "replace")}
                      variant="ghost"
                      size="xs"
                      disabled={controlsDisabled()}
                      class={SETTINGS_ICON_BUTTON_CLASS}
                      accessibilityLabel={t("settings.environment.editor.replaceAria", { name })}
                      onPress={() => {
                        replacing.set(name);
                        replacementValue.set("");
                      }}
                    >
                      <Icon name="pencil" class="size-4" />
                    </Button>
                    <Button
                      testID={sub(rowID, "remove")}
                      variant="ghost"
                      size="xs"
                      disabled={controlsDisabled()}
                      class={SETTINGS_ICON_BUTTON_CLASS}
                      accessibilityLabel={t("settings.environment.editor.removeAria", { name })}
                      onPress={() => void run(() => props.onRemove(name))}
                    >
                      <Icon name="delete-bin" class="size-4" />
                    </Button>
                  </View>
                </If>
              </View>
            );
          }}</Each>
        </View>
      </If>

      <View testID={sub(props.testID, "add-form")} class="gap-1.5">
        <View class="w-full max-w-[32rem] flex-row flex-wrap items-center gap-2">
          <Input
            testID={sub(props.testID, "name")}
            value={newName()}
            onChange={(next) => newName.set(next)}
            onSubmit={() => void handleAdd()}
            placeholder={NAME_PLACEHOLDER}
            label={t("settings.environment.editor.nameAria")}
            invalid={nameInvalid()}
            disabled={controlsDisabled()}
            class="h-8 w-40"
            inputClass="font-mono text-[12px]"
          />
          <Input
            testID={sub(props.testID, "value")}
            masked
            value={newValue()}
            onChange={(next) => newValue.set(next)}
            onSubmit={() => void handleAdd()}
            placeholder={t("settings.environment.editor.valuePlaceholder")}
            label={t("settings.environment.editor.valueAria")}
            disabled={controlsDisabled()}
            class="h-8 min-w-0 flex-1"
            inputClass="font-mono text-[12px]"
          />
          <Button
            testID={sub(props.testID, "add")}
            variant="outline"
            size="xs"
            disabled={controlsDisabled() || !trimmedName() || nameInvalid()}
            class="shrink-0 font-normal"
            accessibilityLabel={t("settings.environment.editor.add")}
            onPress={() => void handleAdd()}
          >
            <Icon name="add" class="size-4" />
            <Text>{t("settings.environment.editor.add")}</Text>
          </Button>
        </View>
        <If when={nameInvalid()}>
          <Text testID={sub(props.testID, "invalid")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
            {t("settings.environment.editor.invalidName")}
          </Text>
        </If>
      </View>
    </View>
  );
}
