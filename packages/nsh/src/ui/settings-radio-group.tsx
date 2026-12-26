import { View, type JSX } from "nsh";

import { cx } from "./class-names";
import { Radio } from "./radio";
import { Content, isText, part, RADIO_LABEL_CLASS, SETTINGS_HELPER_CLASS, SETTINGS_OPTION_STACK_CLASS } from "./settings-section-classes";

export type SettingsRadioOptionProps = {
  selected: boolean;
  onSelect: () => void;
  label: JSX.Element;
  description?: JSX.Element;
  ariaLabel?: string;
  disabled?: boolean;
  class?: string;
  testID?: string;
  controlTestID?: string;
};

export function SettingsRadioOption(props: SettingsRadioOptionProps) {
  return () => {
    const { selected, onSelect, label, description, ariaLabel, disabled = false, testID } = props;
    const keepsDescriptionPressable = disabled && description != null && !isText(description);
    return (
      <View
        testID={keepsDescriptionPressable ? undefined : testID}
        role={keepsDescriptionPressable ? undefined : "button"}
        accessibilityState={keepsDescriptionPressable ? undefined : { pressed: selected, disabled }}
        disabled={disabled && !keepsDescriptionPressable}
        onPress={keepsDescriptionPressable ? undefined : () => {
          if (!disabled) onSelect();
        }}
        class={cx("flex flex-row gap-2 py-0.5 max-[1025px]:pointer-coarse:min-h-9", description != null ? "items-start" : "items-center", disabled && "opacity-60", props.class)}
      >
        {keepsDescriptionPressable ? (
          <View
            testID={testID}
            role="button"
            accessibilityLabel={ariaLabel ?? (isText(label) ? String(label) : undefined)}
            accessibilityState={{ pressed: selected, disabled }}
            disabled
            class="absolute inset-0"
          />
        ) : null}
        <View class={description != null ? "mt-0.5 self-center" : "self-center"}>
          <Radio testID={props.controlTestID ?? part(testID, "radio")} checked={selected} onChange={onSelect} disabled={disabled} accessibilityLabel={ariaLabel} />
        </View>
        <View class="flex min-w-0 shrink flex-col">
          <Content node={label} class={RADIO_LABEL_CLASS} testID={part(testID, "label")} />
          {description != null ? <Content node={description} class={SETTINGS_HELPER_CLASS} testID={part(testID, "description")} /> : null}
        </View>
      </View>
    );
  };
}

export type SettingsRadioGroupProps = {
  accessibilityLabel: string;
  children: JSX.Element;
  class?: string;
  testID?: string;
};

export function SettingsRadioGroup(props: SettingsRadioGroupProps) {
  return () => (
    <View testID={props.testID} role="radiogroup" accessibilityLabel={props.accessibilityLabel} class={cx(SETTINGS_OPTION_STACK_CLASS, props.class)}>
      {props.children}
    </View>
  );
}
