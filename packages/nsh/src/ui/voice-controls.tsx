import { Text, View } from "nsh";
import type { InputRef, JSX, ViewRef } from "nsh";
import { Slider } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { VOICE_TEXT_INPUT_CLASS } from "./compatible-voice-field";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import { settingsAnchor } from "./settings-anchors";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsGroupTitle, SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";

export const VOICE_TRIGGER_CLASS = "h-7 min-w-0 max-w-full max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
export const VOICE_META_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function VoiceToggle(props: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  info?: string;
  settingsItem?: string;
  testID?: string;
  infoTestID?: string;
}) {
  const anchor = settingsAnchor(() => props.settingsItem);
  let box: ViewRef | undefined;
  const change = (checked: boolean) => {
    box?.focus();
    props.onChange(checked);
  };
  return (
    <View ref={anchor.ref} class={cx("min-h-7 max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-2", anchor.highlightClass())}>
      <Checkbox testID={props.testID} ariaLabel={props.label} ref={(view) => { box = view; }} checked={props.checked} onChange={change} />
      <View testID={props.testID && `${props.testID}-label`} focusable={false} accessibilityElementsHidden onPress={() => change(!props.checked)} class="cursor-pointer min-w-0 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center shrink">
        <Text class={cx(VOICE_META_CLASS, "text-foreground")}>{props.label}</Text>
      </View>
      {props.info ? <SettingsInfoHint testID={props.infoTestID}>{props.info}</SettingsInfoHint> : null}
    </View>
  );
}

export function VoiceCard(props: {
  icon: IconName;
  title: string;
  provider: string;
  action?: JSX.Element;
  open: () => void;
  settingsItem: string;
  children?: JSX.Element;
  testID?: string;
}) {
  const anchor = settingsAnchor(() => props.settingsItem);
  const manage = () => t("settings.voice.page.manage");
  return (
    <View ref={anchor.ref} testID={props.testID} class={cx("min-w-0 flex-col rounded-xl bg-oc-tile", anchor.highlightClass())}>
      <View class="flex-1 flex-col gap-3 p-4">
        <View class="min-h-5 flex-row items-center gap-2">
          <Icon name={props.icon} class="size-4 shrink-0 text-primary-text" />
          <SettingsGroupTitle as="h2" class="min-w-0 flex-1">{props.title}</SettingsGroupTitle>
          {props.action}
        </View>
        {props.children}
      </View>
      <View
        testID={props.testID ? `${props.testID}-manage` : undefined}
        role="button"
        onPress={props.open}
        accessibilityLabel={`${props.title}: ${manage()}`}
        class="min-h-9 flex-row items-center gap-1.5 rounded-b-xl border-t border-oc-edge px-4 py-2 hover:bg-foreground/3 focus-visible:bg-interactive-hover"
      >
        <Icon name="settings-3" class="size-3.5 shrink-0 text-muted-foreground" />
        <Text class={cx(VOICE_META_CLASS, "min-w-0 flex-1 text-foreground")}>{manage()}</Text>
        <Text class={cx(VOICE_META_CLASS, "text-muted-foreground")}>{props.provider}</Text>
        <Icon name="arrow-right-s" class="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180" />
      </View>
    </View>
  );
}

export type SpeechControl = {
  id: string;
  label: string;
  value: () => number;
  setValue: (value: number) => void;
  volume?: boolean;
  suffix?: string;
};

const speechControlText = (control: SpeechControl) => control.volume
  ? `${Math.round(control.value() * 100)}%`
  : `${control.value().toFixed(1)}${control.suffix ?? ""}`;

export function SpeechControls(props: { controls: SpeechControl[]; testID?: string }) {
  const part = (control: SpeechControl) => props.testID ? `${props.testID}-${control.id}` : undefined;
  return (
    <View class="flex-row gap-x-3">
      <View class="min-w-0 shrink flex-col">
        {props.controls.map((control) => <View class="h-7 max-[1025px]:pointer-coarse:h-9 justify-center"><Text class={cx(VOICE_META_CLASS, "truncate text-foreground")}>{control.label}</Text></View>)}
      </View>
      <View class="min-w-9 flex-1 flex-col">
        {props.controls.map((control) => (
          <View class="relative justify-center">
            <View class="absolute inset-x-0 h-1 rounded-full bg-interactive-border" style={{ pointerEvents: "none" }} />
            <Slider
              testID={part(control)}
              value={control.value()}
              min={control.volume ? 0 : 0.5}
              max={control.volume ? 1 : 2}
              step={0.1}
              accessibilityLabel={control.label}
              class="w-full min-w-0"
              trackClass="h-7 max-[1025px]:pointer-coarse:h-9 justify-center px-1.5"
              indicatorClass="h-1 bg-transparent"
              rangeClass="bg-transparent"
              thumbClass="size-3 rounded-full bg-primary"
              onChange={({ value }) => { if (!Array.isArray(value)) control.setValue(value); }}
            />
          </View>
        ))}
      </View>
      <View class="w-10.5 shrink-0 flex-col">
        {props.controls.map((control) => (
          <View class="h-7 max-[1025px]:pointer-coarse:h-9 justify-center">
            <Text testID={part(control) && `${part(control)}-value`} class={cx(VOICE_META_CLASS, "text-end whitespace-nowrap tabular-nums text-muted-foreground")}>{speechControlText(control)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function PreviewButton(props: { playing: boolean; disabled?: boolean; onPress: () => void; label?: string; class?: string; testID?: string }) {
  return (
    <Button testID={props.testID} size="sm" variant="ghost" class={cx(SETTINGS_ICON_BUTTON_CLASS, props.class)} accessibilityLabel={props.label ?? t("settings.voice.page.actions.preview")} disabled={props.disabled} onPress={props.onPress}>
      <Icon name={props.playing ? "stop" : "play"} class="size-4" />
    </Button>
  );
}

export function VoiceTextInput(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  commit?: (value: string) => void;
  clearable?: boolean;
  clearLabel?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
  ltr?: boolean;
}) {
  let input: InputRef | null = null;
  const clearable = () => Boolean((props.commit || props.clearable) && props.value);
  return (
    <View class="relative w-full min-w-0 shrink" style={props.ltr ? { direction: "ltr" } : undefined}>
      <Input
        testID={props.testID}
        inputRef={(node) => { input = node; }}
        class={VOICE_TEXT_INPUT_CLASS}
        inputClass={cx("h-5 text-[13.5px] leading-[20px]", clearable() && "pe-6")}
        label={props.label}
        placeholder={props.placeholder}
        value={props.value}
        onChange={props.onChange}
        onFocus={props.onFocus}
        onBlur={() => {
          props.onBlur?.();
          props.commit?.(props.value);
        }}
        onSubmit={(value) => props.commit?.(value)}
        onEscape={props.clearable && props.value ? () => props.onChange("") : undefined}
      />
      {clearable() ? (
        <Button
          testID={props.testID ? `${props.testID}-clear` : undefined}
          variant="ghost"
          size="xs"
          class="absolute end-1 top-1 size-6 text-muted-foreground hover:text-foreground"
          accessibilityLabel={props.clearLabel ?? t("settings.common.actions.clear")}
          onPress={() => {
            props.onChange("");
            props.commit?.("");
            input?.focus();
          }}
        >
          <Icon name="close" class="size-3.5" />
        </Button>
      ) : null}
    </View>
  );
}
