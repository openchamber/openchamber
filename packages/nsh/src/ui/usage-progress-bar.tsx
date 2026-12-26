import { View } from "nsh";
import type { ViewRef } from "nsh";

import { cx } from "./class-names";
import { createSizeTransition } from "./motion/size-transition";

type UsageTone = "safe" | "warn" | "critical";

export type UsageProgressBarProps = {
  percent: number | null;
  tonePercent?: number | null;
  className?: string;
  class?: string;
  clampedPercent?: number | null;
  usageTone?: UsageTone;
  testID?: string;
};

const FILL = {
  safe: "bg-status-success",
  warn: "bg-status-warning",
  critical: "bg-status-error",
} satisfies Record<UsageTone, string>;

export function UsageProgressBar(props: UsageProgressBarProps) {
  const value = () => {
    if (props.clampedPercent !== undefined) return props.clampedPercent ?? 0;
    const percent = props.percent;
    return percent !== null && Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : 0;
  };
  const fill = () => {
    if (props.usageTone !== undefined) return FILL[props.usageTone];
    const percent = props.tonePercent ?? props.percent ?? 0;
    return FILL[percent >= 80 ? "critical" : percent >= 50 ? "warn" : "safe"];
  };

  let bar: ViewRef | null = null;
  createSizeTransition({ size: value, view: () => bar, duration: 300 });

  return (
    <View
      testID={props.testID}
      class={cx("relative flex-row h-2.5 rounded-full bg-interactive-border overflow-hidden", props.className ?? props.class)}
    >
      <View
        ref={(node) => { bar = node; }}
        testID={props.testID && `${props.testID}-fill`}
        class={cx("h-full transition-colors duration-300", fill())}
        style={{ width: `${value()}%` }}
        role="progressbar"
        focusable={false}
        accessibilityValue={{ now: value(), min: 0, max: 100, text: `${value()}%` }}
      />
    </View>
  );
}
