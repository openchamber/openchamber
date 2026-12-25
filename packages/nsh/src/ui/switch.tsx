import { View } from "nsh";
import type { ViewRef } from "nsh";

import { FOCUS_FILL } from "./focus";
import { Spinner } from "./spinner";
import type { SwitchSize } from "./switch.states";
import { takesTooltipPress } from "./tooltip-hold";

export type SwitchProps = {
  checked: boolean;
  label: string;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
  size?: SwitchSize;
  tone?: "primary" | "info";
  class?: string;
  testID?: string;
  viewRef?: (node: ViewRef) => void;
};

const SIZE = {
  default: { track: "h-5 w-9", thumb: "size-4 group-checked:translate-x-4 rtl:group-checked:-translate-x-4" },
  sm: { track: "h-4 w-7", thumb: "size-3 group-checked:translate-x-3 rtl:group-checked:-translate-x-3" },
} satisfies Record<SwitchSize, { track: string; thumb: string }>;

export function Switch(props: SwitchProps) {
  const size = () => SIZE[props.size ?? "default"];
  return (
    <View
      ref={(node) => props.viewRef?.(node)}
      testID={props.testID}
      role="switch"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.checked, disabled: props.disabled === true, busy: props.loading === true }}
      disabled={props.disabled}
      onPress={() => {
        if (!takesTooltipPress()) props.onChange?.(!props.checked);
      }}
      class={`group shrink-0 flex-row items-center rounded-full p-0.5 bg-interactive-border transition-colors ${props.tone === "info" ? "checked:bg-status-info" : "checked:bg-primary"} ${FOCUS_FILL} ${size().track} ${props.class ?? ""}`}
    >
      <View
        testID={props.testID ? `${props.testID}-thumb` : undefined}
        class={`items-center justify-center rounded-full transition-transform ${size().thumb} ${
          props.loading ? "bg-status-warning text-background group-checked:bg-primary-foreground" : "bg-muted-foreground group-checked:bg-primary-foreground"
        }`}
      >
        {props.loading ? <Spinner class="size-3" testID={props.testID ? `${props.testID}-spinner` : undefined} /> : null}
      </View>
    </View>
  );
}
