import { Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { LABEL } from "./sidebar-sections-model";
import { Switch } from "./switch";

export function SectionSwitchRow(props: { label: string; checked: boolean; onChange: (next: boolean) => void; testID?: string }) {
  let node: ViewRef | null = null;
  return (
    <View class="flex-row items-center gap-2">
      <Text
        testID={props.testID ? `${props.testID}-label` : undefined}
        focusable={false}
        class={`flex-1 ${LABEL}`}
        onPress={() => {
          node?.focus();
          props.onChange(!props.checked);
        }}
      >
        {props.label}
      </Text>
      <Switch viewRef={(view) => { node = view; }} testID={props.testID} size="sm" checked={props.checked} onChange={props.onChange} label={props.label} />
    </View>
  );
}
