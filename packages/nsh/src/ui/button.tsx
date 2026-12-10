import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ButtonSize, ButtonVariant } from "./button.states";

export type ButtonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  pressed?: boolean;
  onPress?: () => void;
  label?: string;
  children?: JSX.Element;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
};

const BASE = "relative flex-row items-center justify-center gap-2 shrink-0 whitespace-nowrap font-medium disabled:opacity-50";

const RAISED_BUTTON = "border shadow-[0_1px_1.5px_rgba(0,0,0,0.1)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]";
const RAISED = "inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

const VARIANT = {
  default: `${RAISED_BUTTON} border-btn-default-border bg-btn-default-bg text-btn-default-fg hover:bg-btn-default-bg-hover active:bg-btn-default-bg-active`,
  destructive: `${RAISED_BUTTON} border-btn-destructive-border bg-btn-destructive-bg text-btn-destructive-fg hover:bg-btn-destructive-bg-hover active:bg-btn-destructive-bg-active`,
  info: `${RAISED_BUTTON} border-btn-info-border bg-btn-info-bg text-btn-info-fg hover:bg-btn-info-bg-hover active:bg-btn-info-bg-active`,
  neutral: `${RAISED} bg-btn-neutral-bg text-btn-neutral-fg hover:bg-btn-neutral-bg-hover active:bg-btn-neutral-bg-active`,
  outline: `${RAISED} bg-btn-outline-bg text-btn-outline-fg hover:bg-btn-outline-bg-hover active:bg-btn-outline-bg-active`,
  chip: "bg-btn-chip-bg text-btn-chip-fg hover:bg-btn-chip-bg-hover aria-pressed:bg-btn-chip-bg-pressed aria-pressed:text-btn-chip-fg-pressed",
  secondary: "bg-btn-secondary-bg text-btn-secondary-fg hover:bg-btn-secondary-bg-hover active:bg-btn-secondary-bg-active",
  ghost: "text-btn-ghost-fg hover:bg-btn-ghost-bg-hover",
  link: "text-btn-link-fg hover:underline",
} satisfies Record<ButtonVariant, string>;

const SIZE = {
  default: "h-8 px-3 rounded-[7px] text-[13.5px] leading-[20px]",
  sm: "h-7 gap-1.5 px-2.5 rounded-[7px] text-[13.5px] leading-[20px]",
  xs: "h-6 gap-1 px-2 rounded-[5px] text-[12px] leading-[17px]",
  lg: "h-9 px-4 rounded-[9px] text-[13.5px] leading-[20px]",
  icon: "size-8 rounded-[7px] text-[13.5px] leading-[20px]",
} satisfies Record<ButtonSize, string>;

export function Button(props: ButtonProps) {
  const classes = () =>
    [BASE, VARIANT[props.variant ?? "default"], SIZE[props.size ?? "default"], props.class].filter(Boolean).join(" ");
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled: props.disabled === true, pressed: props.pressed }}
      disabled={props.disabled}
      onPress={props.onPress}
      class={classes()}
    >
      {props.label === undefined ? props.children : <Text>{props.label}</Text>}
    </View>
  );
}
