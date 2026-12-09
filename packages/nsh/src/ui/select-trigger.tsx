import { Text, View } from "nsh";

import { Edge } from "./edge";
import { Icon } from "./icon";

export type SelectTriggerProps = {
  value: string;
  label: string;
  disabled?: boolean;
  onPress?: () => void;
};

export function SelectTrigger(props: SelectTriggerProps) {
  return (
    <View
      role="combobox"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      class="relative h-7 shrink-0 flex-row items-center gap-1.5 rounded-[7px] bg-select-trigger px-2.5 text-[13.5px] leading-[20px] text-foreground shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50"
    >
      <Edge radius={7} class="border-foreground/16 dark:border-foreground/14" />
      <Text class="whitespace-nowrap">{props.value}</Text>
      <Icon name="arrow-down-s" class="text-muted-foreground opacity-50" />
    </View>
  );
}
