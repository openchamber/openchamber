import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { Edge, TopLight } from "../edge";
import { Icon } from "../icon";
import type { DropdownTriggerSize } from "./dropdown-trigger.states";

export type { DropdownTriggerSize };

export type DropdownTriggerProps = {
  label?: string;
  children?: JSX.Element;
  size?: DropdownTriggerSize;
  inline?: boolean;
  expanded?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  role?: "button" | "combobox";
  onPress?: () => void;
  testID?: string;
  class?: string;
};

const RADIUS = 7;

const RAISED =
  "relative flex-row items-center justify-between gap-1.5 rounded-[7px] bg-dropdown-trigger-bg text-surface-elevated-foreground text-[13.5px] leading-[20px] whitespace-nowrap shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:bg-dropdown-trigger-bg-hover aria-expanded:bg-dropdown-trigger-bg-open disabled:opacity-50";

export const dropdownTriggerSizeClass = {
  default: "h-7 min-h-7 px-2.5",
  mobile: "h-8 min-h-8 px-3 max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  touch: "h-11 min-h-11 px-3",
} satisfies Record<DropdownTriggerSize, string>;

export const INLINE_DROPDOWN_TRIGGER_CLASS =
  "relative h-8 max-w-full min-w-0 flex-row items-center gap-1.5 px-1.5 rounded-[7px] bg-transparent text-[16px] leading-[24px] text-surface-elevated-foreground whitespace-nowrap aria-expanded:bg-interactive-hover/50 dark:bg-transparent disabled:opacity-50";

export function dropdownTriggerVariants(options: { size?: DropdownTriggerSize } = {}) {
  return `${RAISED} ${dropdownTriggerSizeClass[options.size ?? "default"]}`;
}

export function DropdownTriggerEdges(props: { invalid?: boolean }) {
  return (
    <>
      <Edge radius={RADIUS} class={props.invalid ? "border-status-error" : "border-foreground/16 dark:border-foreground/14"} />
      <TopLight radius={RADIUS} class="hidden dark:flex h-[0.5px] bg-foreground/8" />
    </>
  );
}

export function DropdownTrigger(props: DropdownTriggerProps) {
  const classes = () =>
    [props.inline ? INLINE_DROPDOWN_TRIGGER_CLASS : dropdownTriggerVariants({ size: props.size }), props.class].filter(Boolean).join(" ");
  return (
    <View
      testID={props.testID}
      role={props.role ?? "button"}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: props.disabled === true, expanded: props.expanded }}
      disabled={props.disabled}
      onPress={props.onPress}
      class={classes()}
    >
      {props.inline ? null : <DropdownTriggerEdges invalid={props.invalid} />}
      {props.label === undefined ? props.children : <Text>{props.label}</Text>}
      <Icon name="arrow-down-s" class="text-muted-foreground" />
    </View>
  );
}
