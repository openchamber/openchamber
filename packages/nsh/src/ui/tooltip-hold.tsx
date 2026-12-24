import { View } from "nsh";
import type { ViewProps } from "nsh";

const PRESS_AFTER_LIFT_MS = 50;

let lifted = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function liftTooltipHold() {
  clearTimeout(timer);
  lifted = true;
  timer = setTimeout(() => {
    lifted = false;
  }, PRESS_AFTER_LIFT_MS);
}

export function takesTooltipPress(): boolean {
  const taken = lifted;
  lifted = false;
  return taken;
}

export function TooltipPressable(props: ViewProps) {
  return (
    <View
      {...props}
      onPress={props.onPress ? (event) => {
        if (!takesTooltipPress()) props.onPress?.(event);
      } : undefined}
    >
      {props.children}
    </View>
  );
}
