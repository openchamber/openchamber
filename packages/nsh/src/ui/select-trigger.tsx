import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { dialogTextField } from "./dialog/focus-scope";
import { TopLight } from "./edge";
import { Icon } from "./icon";

export type SelectTriggerProps = {
  value: string;
  label: string;
  placeholder?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  onPress?: () => void;
  onWidth?: (width: number) => void;
  class?: string;
  testID?: string;
  children?: JSX.Element;
};

export function SelectTrigger(props: SelectTriggerProps) {
  const registerField = dialogTextField();
  return (
    <View
      ref={(node) => registerField({ focus: () => node.focus(), measure: () => node.measure(), available: () => props.disabled !== true })}
      testID={props.testID}
      role="combobox"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true, invalid: props.invalid === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      onLayout={({ bounds }) => props.onWidth?.(bounds.size.width)}
      class={`relative h-7 min-h-7 shrink-0 flex-row items-center justify-between gap-1.5 rounded-[7px] bg-dropdown-trigger-bg px-2.5 text-[13.5px] leading-[20px] antialiased hover:bg-dropdown-trigger-bg-hover aria-expanded:bg-dropdown-trigger-bg-open focus:bg-dropdown-trigger-bg-hover inset-ring-[0.5px] ${props.invalid ? "inset-ring-status-error" : "inset-ring-foreground/16 dark:inset-ring-foreground/14"} shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50 ${props.placeholder ? "text-muted-foreground" : "text-foreground"} ${props.class ?? ""}`}
    >
      <TopLight radius={7} class="hidden dark:flex h-[0.5px] bg-foreground/8" />
      {props.children ?? <Text class="min-w-0 shrink whitespace-nowrap">{props.value}</Text>}
      <Icon name="arrow-down-s" class="text-muted-foreground opacity-50" />
    </View>
  );
}
