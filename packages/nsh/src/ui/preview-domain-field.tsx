import { Text, View } from "nsh";
import { Input } from "nsh/base";

import { onFieldLeave } from "../host/focus";
import { t } from "../lib/i18n";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsStackedField } from "./settings-section";

type PreviewDomain = {
  value: string | undefined;
  setValue: (value: string) => void;
  invalid: boolean;
  setInvalid: (invalid: boolean) => void;
  failed: boolean;
  saving: boolean;
  save: () => Promise<void>;
};

export type PreviewDomainFieldProps = {
  previewDomain?: PreviewDomain;
  testID?: string;
};

const STATUS_CLASS = "shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-destructive";

export function PreviewDomainField(props: PreviewDomainFieldProps = {}) {
  const label = () => t("settings.machines.previewDomain");
  const disabled = () => props.previewDomain?.value === undefined || props.previewDomain.saving;
  const visit = onFieldLeave(() => {
    if (!disabled()) void props.previewDomain?.save();
  });
  const statusID = (status: string) => props.testID === undefined ? undefined : `${props.testID}-${status}`;

  return (
    <SettingsStackedField label={label()} settingsItem="machines.preview-domain">
      <View class={disabled() ? "group w-full min-w-0 shrink opacity-50" : "group w-full min-w-0 shrink"}>
        <Input
          testID={props.testID}
          role="textbox"
          accessibilityLabel={label()}
          accessibilityState={{ disabled: disabled(), invalid: props.previewDomain?.invalid ?? false }}
          keyboardType="url"
          style={{ direction: "ltr" }}
          maxLength={512}
          placeholder="https://preview.example.net"
          value={props.previewDomain?.value ?? ""}
          disabled={disabled()}
          readonly={disabled()}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          submitBehavior="blurAndSubmit"
          onChange={({ value }) => {
            if (disabled()) return;
            props.previewDomain?.setValue(value);
            props.previewDomain?.setInvalid(false);
          }}
          onFocus={visit.onFocus}
          onBlur={visit.onBlur}
          class={`${FIELD_SURFACE} h-8 max-[1025px]:pointer-coarse:min-h-9 w-full min-w-0 px-2.5 py-1 text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-start placeholder:text-muted-foreground selection:bg-interactive-selection ${disabled() ? "hover:bg-field-bg" : ""}`}
        />
        <FieldEdges radius={7} invalid={props.previewDomain?.invalid} />
      </View>
      {props.previewDomain?.invalid ? (
        <Text testID={statusID("invalid")} accessibilityLiveRegion="polite" class={STATUS_CLASS}>
          {t("settings.machines.previewDomainFormat")}
        </Text>
      ) : null}
      {props.previewDomain?.failed ? (
        <Text testID={statusID("failed")} accessibilityLiveRegion="polite" class={STATUS_CLASS}>
          {t(props.previewDomain.value === undefined ? "common.unavailable" : "filesView.toast.saveFailed")}
        </Text>
      ) : null}
    </SettingsStackedField>
  );
}
