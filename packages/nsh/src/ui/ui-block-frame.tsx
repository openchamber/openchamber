import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { cx } from "./class-names";
import { BoxDepth, formatNumber, InCardContext } from "./ui-block-kit";
import { MICRO } from "./ui-block-tones";

export function Box(props: { class?: string; testID?: string; children?: JSX.Element }) {
  const depth = BoxDepth();
  return (
    <View testID={props.testID} class={cx("rounded-xl px-3 py-2.5", depth > 0 ? "bg-tile-inset" : "bg-oc-tile", props.class)}>
      <BoxDepth.Provider value={depth + 1}>{props.children}</BoxDepth.Provider>
    </View>
  );
}

export function ChartFrame(props: { class?: string; children?: JSX.Element }) {
  const inCard = InCardContext();
  return inCard ? <View class={props.class}>{props.children}</View> : <Box class={props.class}>{props.children}</Box>;
}

const RULER_INNER_LABELS_WIDTH = 256;

export function Ruler(props: { ticks: number[]; class?: string }) {
  const width = signal(0);
  return () => {
    const labels = props.ticks.map(formatNumber);
    const last = labels.length - 1;
    const endpointsOnly = width() < RULER_INNER_LABELS_WIDTH || labels.some((label) => label.length > 4);
    return (
      <View class={cx("relative h-5", props.class)} onLayout={(event) => width.set(event.bounds.size.width)}>
        {labels.map((label, index) => {
          const edge = index === 0 || index === last;
          if (endpointsOnly && !edge) return null;
          return (
            <Text
              class={cx(
                "absolute truncate tabular-nums text-muted-foreground",
                MICRO,
                index === last ? "end-0 max-w-[49%] text-end" : index === 0 ? "start-0 max-w-[49%]" : "text-center",
              )}
              style={edge ? undefined : { start: `${(100 * (index - 0.5)) / last}%`, width: `${100 / last}%` }}
            >
              {label.length > 8 ? (props.ticks[index] ?? 0).toExponential(2) : label}
            </Text>
          );
        })}
      </View>
    );
  };
}
