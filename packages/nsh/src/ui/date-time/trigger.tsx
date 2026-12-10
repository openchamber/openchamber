import { View } from "nsh";
import type { JSX } from "nsh";

import { Edge, TopLight } from "../edge";

export type TriggerProps = {
  open?: boolean;
  disabled?: boolean;
  label?: string;
  testID?: string;
  class?: string;
  children?: JSX.Element;
};

const TRIGGER =
  "relative h-7 min-h-7 shrink-0 flex-row items-center justify-between gap-1.5 rounded-[7px] px-2.5 whitespace-nowrap text-[13.5px] leading-[20px] text-surface-elevated-foreground antialiased shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50";

export function Trigger(props: TriggerProps) {
  const classes = () =>
    [TRIGGER, props.open ? "bg-date-trigger-bg-open" : "bg-date-trigger-bg hover:bg-date-trigger-bg-hover", props.class]
      .filter(Boolean)
      .join(" ");
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true, expanded: props.open === true }}
      disabled={props.disabled}
      class={classes()}
    >
      <Edge radius={7} class="border-foreground/16 dark:border-foreground/14" />
      <TopLight radius={7} class="hidden dark:flex h-[0.5px] bg-foreground/8" />
      {props.children}
    </View>
  );
}
