import { cleanup, createAnimatedValue, platform, Text, View } from "nsh";

import { MIN_COLUMN_PX } from "./column-resize-handle.states";
import { edgePress } from "./edge-press";

export type ColumnResizeHandleProps = {
  label: string;
  width: number;
  onResize: (width: number) => void;
  onResizeEnd: (width: number) => void;
  onReset: () => void;
  rtl?: boolean;
  tabStop?: boolean;
  testID?: string;
};

const STEP = 10;
const coarse = platform.idiom === "phone" || platform.idiom === "pad";

export function ColumnResizeHandle(props: ColumnResizeHandleProps) {
  const drag = createAnimatedValue(0);
  let start = 0;
  let last = 0;
  let follow: ReturnType<typeof setInterval> | undefined;
  const sign = () => (props.rtl ? -1 : 1);
  const widthAt = (dx: number) => Math.max(MIN_COLUMN_PX, Math.round(start + dx * sign()));
  const stop = () => {
    if (follow !== undefined) clearInterval(follow);
    follow = undefined;
  };
  cleanup(stop);
  return (
    <View
      testID={props.testID}
      {...edgePress}
      role="adjustable"
      focusable={props.tabStop ?? false}
      accessibilityLabel={props.label}
      accessibilityValue={{ text: `${Math.round(props.width)}` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ actionName }) => {
        const next = Math.max(MIN_COLUMN_PX, Math.round(props.width + (actionName === "increment" ? STEP : -STEP)));
        props.onResizeEnd(next);
      }}
      pan={{ x: drag }}
      onPanStart={() => {
        start = props.width;
        last = start;
        drag.set(0);
        stop();
        follow = setInterval(() => {
          void drag.getValue().then((dx) => {
            const next = widthAt(dx);
            if (follow === undefined || next === last) return;
            last = next;
            props.onResize(next);
          });
        }, 16);
      }}
      onPanEnd={(event) => {
        stop();
        const next = widthAt(event.translation.x);
        props.onResize(next);
        props.onResizeEnd(next);
      }}
      onPress={(event) => {
        if (event.clickCount === 2) props.onReset();
      }}
      style={{ cursor: "col-resize" }}
      class={`group absolute inset-y-0 end-0 z-10 ${coarse ? "w-5" : "w-2"}`}
    >
      <View class="absolute inset-y-0 end-0 w-px bg-transparent group-hover:bg-primary-base" />
      <Text testID={props.testID ? `${props.testID}-grip` : undefined} class="absolute inset-0 select-none">{" "}</Text>
    </View>
  );
}
