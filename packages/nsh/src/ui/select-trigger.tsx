import { Text, View } from "nsh";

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
      class="h-7 shrink-0 flex-row items-center gap-1.5 rounded-[7px] bg-select-trigger px-2.5 text-[13.5px] leading-[20px] text-foreground inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 disabled:opacity-50"
    >
      <Text class="whitespace-nowrap">{props.value}</Text>
      <Icon name="arrow-down-s" class="text-muted-foreground opacity-50" />
    </View>
  );
}
