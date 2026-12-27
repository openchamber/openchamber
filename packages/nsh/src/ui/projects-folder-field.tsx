import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Input } from "./input/input";
import { SettingsStackedField } from "./settings-section";

const MAX_PATH_LENGTH = 4096;

export type ProjectsFolderFieldProps = {
  value?: string;
  setValue?: (value: string) => void;
  loadFailed?: boolean;
  save?: () => void | Promise<void>;
  testID?: string;
};

export function ProjectsFolderField(props: ProjectsFolderFieldProps = {}) {
  const label = () => t("settings.machines.projectsFolder.label");
  const partID = (part: string) => props.testID === undefined ? undefined : `${props.testID}-${part}`;

  return (
    <SettingsStackedField
      testID={props.testID}
      label={label()}
      info={t("settings.machines.projectsFolder.info")}
      settingsItem="machines.projects-folder"
    >
      <View class="w-full min-w-0 shrink" style={{ direction: "ltr" }}>
        <Input
          testID={partID("input")}
          value={props.value ?? ""}
          disabled={props.value === undefined}
          placeholder="~/projects"
          label={label()}
          class={props.value === undefined ? "hover:bg-field-bg" : undefined}
          inputClass="text-start"
          onChange={(value) => {
            const previous = props.value;
            if (previous === undefined || (previous !== "" && value.length > MAX_PATH_LENGTH)) return;
            props.setValue?.(value.slice(0, MAX_PATH_LENGTH));
          }}
          submitBehavior="blurAndSubmit"
          onBlur={() => {
            if (props.value !== undefined) void props.save?.();
          }}
        />
      </View>
      <If when={props.loadFailed}>
        <Text
          testID={partID("error")}
          role="text"
          accessibilityLiveRegion="polite"
          class="shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-destructive"
        >
          {t("settings.machines.projectsFolder.loadFailed")}
        </Text>
      </If>
    </SettingsStackedField>
  );
}
