import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { Icon } from "../icon";
import type { IconName } from "../icon";
import { Input } from "../input/input";

export const PICKER_SECTION_HEADER_CLASS =
  "flex-row items-center gap-2 px-2 py-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold uppercase tracking-wider text-muted-foreground";

export type MobileSheetSectionProps = {
  title: string;
  hint?: string;
  testID?: string;
  children?: JSX.Element;
};

export function MobileSheetSection(props: MobileSheetSectionProps) {
  return (
    <View testID={props.testID} role="group" accessibilityLabel={props.title} class="pt-2 first:pt-0">
      <View class={PICKER_SECTION_HEADER_CLASS}>
        <Text class="min-w-0 shrink truncate">{props.title}</Text>
        {props.hint ? <Text class="ms-auto shrink-0 font-normal normal-case tracking-normal">{props.hint}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

export type MobileSheetRowProps = {
  icon?: IconName;
  leading?: JSX.Element;
  meta?: string;
  trailing?: JSX.Element;
  action?: JSX.Element;
  selected?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  onPress?: () => void;
  label?: JSX.Element;
  content?: JSX.Element;
  labelDirection?: "auto";
  accessibilityLabel?: string;
  testID?: string;
  rowTestID?: string;
};

export function MobileSheetRow(props: MobileSheetRowProps) {
  const tone = () =>
    props.selected
      ? "bg-interactive-selection text-interactive-selection-foreground"
      : props.destructive
        ? "text-status-error"
        : "";
  const iconTone = () => (!props.destructive && !props.selected ? "text-muted-foreground" : "");
  return (
    <View
      testID={props.rowTestID}
      class={`min-h-[31px] flex-row items-center gap-1 rounded-[7px] pointer-coarse:min-h-11 ${props.action ? "pe-1" : ""} ${tone()}`}
    >
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={props.accessibilityLabel}
        accessibilityState={{ disabled: props.disabled === true, current: props.selected ? true : undefined, expanded: props.expanded }}
        disabled={props.disabled}
        onPress={props.onPress}
        class="min-w-0 flex-1 flex-row items-center gap-2.5 self-stretch rounded-[7px] px-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium active:bg-interactive-hover disabled:opacity-50"
      >
        {props.icon ? <Icon name={props.icon} class={`size-4 ${iconTone()}`} /> : props.leading}
        {props.content ? <View class="min-w-0 flex-1 flex-row items-center">{props.content}</View> : <Text class="min-w-0 flex-1 truncate text-start" style={props.labelDirection ? { writingDirection: props.labelDirection } : undefined}>{props.label}</Text>}
        {props.meta ? <Text class="shrink-0 font-normal text-muted-foreground">{props.meta}</Text> : null}
        {props.trailing}
        {props.selected ? <Icon name="check" class="size-4" /> : null}
      </View>
      {props.action}
    </View>
  );
}

export type MobileSheetSearchProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  actions?: JSX.Element;
  testID?: string;
  inputTestID?: string;
};

export function MobileSheetSearch(props: MobileSheetSearchProps) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-1 border-b border-oc-edge-muted px-2 py-1">
      <View class="relative min-w-0 flex-1 flex-row items-center">
        <Icon name="search" class="absolute start-2.5 size-3.5 text-muted-foreground" />
        <Input
          testID={props.inputTestID}
          bare
          size="compact"
          value={props.value}
          onChange={props.onChange}
          label={props.placeholder}
          placeholder={props.placeholder}
          class="rounded-none ps-8 pe-0 max-[1025px]:pointer-coarse:min-h-9"
          inputClass="text-[12.5px] max-[1025px]:pointer-coarse:text-[16px]"
        />
      </View>
      {props.actions}
    </View>
  );
}
