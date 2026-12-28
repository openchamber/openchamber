import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { dialogTextField } from "./dialog/focus-scope";
import { menuTriggerClass } from "./dropdown-menu/menu-held-area";
import { DROPDOWN_TRIGGER_FILL } from "./dropdown-trigger/dropdown-trigger";
import { HairlineLight } from "./edge";
import { Icon } from "./icon";
import { keepLettersFromList } from "./typed-letters";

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
      onFocusIn={keepLettersFromList}
      onLayout={({ bounds }) => props.onWidth?.(bounds.size.width)}
      class={`relative h-7 min-h-7 max-[1025px]:pointer-coarse:min-h-9 shrink-0 flex-row items-center justify-between gap-1.5 rounded-[7px] ${DROPDOWN_TRIGGER_FILL} px-2.5 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] antialiased aria-expanded:bg-dropdown-trigger-bg-open aria-expanded:from-transparent focus:bg-dropdown-trigger-bg-hover focus:from-transparent inset-ring-[0.5px] ${props.invalid ? "inset-ring-status-error" : "inset-ring-foreground/16 dark:inset-ring-foreground/14"} shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50 ${props.placeholder ? "text-muted-foreground" : "text-foreground"} ${menuTriggerClass()} ${props.class ?? ""}`}
    >
      <HairlineLight radius={7} />
      {props.children ?? <Text class="min-w-0 shrink truncate">{props.value}</Text>}
      <Icon name="arrow-down-s" class="text-muted-foreground opacity-50" />
    </View>
  );
}
