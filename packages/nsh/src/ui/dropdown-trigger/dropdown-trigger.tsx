import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { HairlineLight, HairlineRing } from "../edge";
import { FOCUS_FILL } from "../focus";
import { Icon } from "../icon";
import { TooltipView } from "../tooltip-hold";
import type { DropdownTriggerSize } from "./dropdown-trigger.states";

export type { DropdownTriggerSize };

export type DropdownTriggerProps = {
  label?: string;
  children?: JSX.Element;
  size?: DropdownTriggerSize;
  inline?: boolean;
  iconOnly?: boolean;
  expanded?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  role?: "button" | "combobox";
  onPress?: () => void;
  tooltip?: JSX.Element;
  testID?: string;
  class?: string;
};

const RADIUS = 7;

export const DROPDOWN_TRIGGER_FILL =
  "bg-dropdown-trigger-bg dark:bg-linear-to-b from-foreground/1 to-transparent to-50% hover:bg-dropdown-trigger-bg-hover hover:from-transparent";

export const SHEET_TRIGGER_FILL = "aria-expanded:bg-dropdown-trigger-bg aria-expanded:from-foreground/1";

const RAISED =
  `relative flex-row items-center justify-between gap-1.5 rounded-[7px] ${DROPDOWN_TRIGGER_FILL} text-surface-elevated-foreground text-[13.5px] leading-[20px] whitespace-nowrap shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] aria-expanded:bg-dropdown-trigger-bg-open aria-expanded:from-transparent aria-expanded:focus-visible:from-interactive-hover aria-expanded:focus-visible:to-interactive-hover disabled:opacity-50`;

export const dropdownTriggerSizeClass = {
  default: "h-7 min-h-7 px-2.5 max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  mobile: "h-8 min-h-8 px-3 max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  touch: "h-11 min-h-11 px-3",
} satisfies Record<DropdownTriggerSize, string>;

export const INLINE_DROPDOWN_TRIGGER_CLASS =
  `relative h-8 max-[1025px]:pointer-coarse:min-h-9 max-w-full min-w-0 flex-row items-center gap-1.5 px-1.5 rounded-[7px] bg-transparent text-[16px] leading-[24px] text-surface-elevated-foreground whitespace-nowrap aria-expanded:bg-interactive-hover/50 dark:bg-transparent ${FOCUS_FILL}`;

export function dropdownTriggerVariants(options: { size?: DropdownTriggerSize } = {}) {
  return `${RAISED} ${dropdownTriggerSizeClass[options.size ?? "default"]}`;
}

export function DropdownTriggerEdges(props: { invalid?: boolean }) {
  return (
    <>
      <HairlineRing radius={RADIUS} class={props.invalid ? "inset-ring-status-error" : "inset-ring-foreground/16 dark:inset-ring-foreground/14"} />
      <HairlineLight radius={RADIUS} />
    </>
  );
}

export function DropdownTrigger(props: DropdownTriggerProps) {
  const classes = () =>
    [props.inline ? INLINE_DROPDOWN_TRIGGER_CLASS : dropdownTriggerVariants({ size: props.size }), props.class].filter(Boolean).join(" ");
  return (
    <TooltipView
      testID={props.testID}
      tooltip={props.tooltip}
      role={props.role ?? "button"}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: props.disabled === true, expanded: props.expanded }}
      disabled={props.disabled}
      onPress={props.onPress}
      class={classes()}
    >
      {props.inline ? null : <DropdownTriggerEdges invalid={props.invalid} />}
      {props.label === undefined ? props.children : <Text>{props.label}</Text>}
      {props.iconOnly ? null : <Icon name="arrow-down-s" class={props.size === "touch" ? "text-muted-foreground opacity-50" : "text-muted-foreground"} />}
    </TooltipView>
  );
}
