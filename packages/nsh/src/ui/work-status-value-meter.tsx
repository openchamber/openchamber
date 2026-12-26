import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { useSmallTouchScreen } from "./work-status-press-area";
import { WorkStatusTouch } from "./work-status-touch";

const valueColors = {
  default: "",
  muted: "text-muted-foreground",
  success: "text-status-success",
  error: "text-status-error",
  warning: "text-status-warning",
  info: "text-status-info",
};

export function WorkStatusValue(props: {
  children: JSX.Element;
  tone?: keyof typeof valueColors;
  direction?: "ltr";
  testID?: string;
}) {
  return (
    <Text
      testID={props.testID}
      class={valueColors[props.tone ?? "default"]}
      style={{ writingDirection: props.direction ?? "auto" }}
    >
      {props.children}
    </Text>
  );
}

const tokenOf = (color: string | undefined) => /^var\(--([\w-]+)\)$/.exec(color ?? "")?.[1];

export function WorkStatusMeter(props: {
  percent: number;
  color?: string;
  colorToken?: string;
  touch?: boolean;
  testID?: string;
}) {
  const inTouch = WorkStatusTouch();
  const smallTouch = useSmallTouchScreen();
  const token = () => props.colorToken ?? tokenOf(props.color);
  return (
    <View
      testID={props.testID}
      class={`h-1 shrink-0 flex-row overflow-hidden rounded-full bg-work-status-meter-track ${
        (props.touch ?? inTouch) ? "mx-2.5 mb-2" : "mx-1 mt-[3px] mb-[5px]"
      }`}
      style={smallTouch() ? { pointerEvents: "none" } : undefined}
    >
      <View
        testID={props.testID ? `${props.testID}-fill` : undefined}
        class={`h-full shrink-0 rounded-full ${token() ? `bg-${token()}` : ""}`}
        style={{
          width: `${Math.max(0, Math.min(100, props.percent))}%`,
          minWidth: props.percent > 0 ? 4 : 0,
          backgroundColor: token() ? undefined : props.color,
        }}
      />
    </View>
  );
}
