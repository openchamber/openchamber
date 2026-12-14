import { View } from "nsh";
import type { JSX } from "nsh";

import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";

export type RowMarkTooltipProps = {
  label: string;
  children: JSX.Element;
  testID?: string;
};

export function RowMarkTooltip(props: RowMarkTooltipProps) {
  return (
    <SidebarRowMarkTooltip
      label={props.label}
      testID={props.testID ? `${props.testID}-popup` : undefined}
      renderTrigger={(bindings) => (
        <View {...bindings} testID={props.testID} class="shrink-0">
          {props.children}
        </View>
      )}
    />
  );
}
