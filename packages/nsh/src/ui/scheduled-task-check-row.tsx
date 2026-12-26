import { Text, View } from "nsh";

import { Checkbox } from "./checkbox";

export function CheckRow(props: { checked: boolean; onChange: (checked: boolean) => void; label: string; ariaLabel?: string; testID?: string }) {
  return (
    <View class="flex-row items-center gap-2 self-start">
      <Checkbox testID={props.testID} checked={props.checked} onChange={props.onChange} ariaLabel={props.ariaLabel ?? props.label} />
      <Text focusable={false} class="cursor-pointer text-[12.5px] leading-[18px]" onPress={() => props.onChange(!props.checked)}>{props.label}</Text>
    </View>
  );
}
