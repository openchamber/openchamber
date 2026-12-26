import { cleanup, Text, View } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";

import { plainRef } from "../web/page/plain-ref";
import type { ButtonSize, ButtonVariant } from "./button.states";
import { ButtonIconSlotProvider, createButtonIconSlot } from "./button-icon-slot";
import { dialogPreferredFocus } from "./dialog/focus-scope";
import { FOCUS_FILL } from "./focus";
import { givenProps } from "./given-props";
import { KeepsFieldFocus } from "./keep-field-focus";
import { focusOnPress, noteButtonBlur, noteButtonFocus, noteButtonRemoved } from "./press-focus";
import { SettingsButtons } from "./settings-buttons";
import { AttachedHold, takesTooltipPress, useAttachedHold } from "./tooltip-hold";

export type ButtonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  pressed?: boolean;
  onPress?: () => void;
  focusable?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onMouseLeave?: () => void;
  label?: string;
  children?: JSX.Element;
  accessibilityLabel?: string;
  /** In a dialog, it takes the focus as the dialog opens (React's autoFocus). */
  autoFocus?: boolean;
  /** A hint on the button's own view (React's tooltip on the trigger), so a menu trigger keeps its button as the element the pointer and the keyboard focus land on. */
  tooltip?: JSX.Element;
  ref?: (node: ViewRef) => void;
  testID?: string;
  class?: string;
};

const BASE = "relative flex-row items-center justify-center gap-2 shrink-0 whitespace-nowrap font-medium transition duration-150 ease-out disabled:cursor-default disabled:opacity-50 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9";

const RAISED_BUTTON = "border shadow-[0_1px_1.5px_rgba(0,0,0,0.1)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]";
const RAISED = "inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

const VARIANT = {
  default: `${RAISED_BUTTON} border-btn-default-border bg-btn-default-bg text-btn-default-fg hover:bg-btn-default-bg-hover active:bg-btn-default-bg-active`,
  destructive: `${RAISED_BUTTON} border-btn-destructive-border bg-btn-destructive-bg text-btn-destructive-fg hover:bg-btn-destructive-bg-hover active:bg-btn-destructive-bg-active`,
  info: `${RAISED_BUTTON} border-btn-info-border bg-btn-info-bg text-btn-info-fg hover:bg-btn-info-bg-hover active:bg-btn-info-bg-active`,
  neutral: `${RAISED} transition-opacity bg-btn-neutral-bg text-btn-neutral-fg hover:bg-btn-neutral-bg-hover active:bg-btn-neutral-bg-active`,
  outline: `${RAISED} transition-opacity bg-btn-outline-bg text-btn-outline-fg hover:bg-btn-outline-bg-hover active:bg-btn-outline-bg-active`,
  chip: "bg-btn-chip-bg text-btn-chip-fg hover:bg-btn-chip-bg-hover aria-pressed:bg-btn-chip-bg-pressed aria-pressed:text-btn-chip-fg-pressed",
  secondary: "transition-opacity bg-btn-secondary-bg text-btn-secondary-fg hover:bg-btn-secondary-bg-hover active:bg-btn-secondary-bg-active",
  ghost: "text-btn-ghost-fg hover:bg-btn-ghost-bg-hover",
  link: "text-btn-link-fg hover:underline",
} satisfies Record<ButtonVariant, string>;

const FOCUS = {
  default: FOCUS_FILL,
  destructive: FOCUS_FILL,
  info: FOCUS_FILL,
  neutral: "focus-visible:bg-btn-neutral-bg-hover focus-visible:active:bg-btn-neutral-bg-hover",
  outline: "focus-visible:bg-btn-outline-bg-hover focus-visible:active:bg-btn-outline-bg-hover",
  chip: FOCUS_FILL,
  secondary: "focus-visible:bg-btn-secondary-bg-hover focus-visible:active:bg-btn-secondary-bg-hover",
  ghost: FOCUS_FILL,
  link: FOCUS_FILL,
} satisfies Record<ButtonVariant, string>;

function withFocusFill(variant: ButtonVariant, own = "") {
  const rest = own.replace(FOCUS_FILL, "");
  if (rest.includes("focus-visible:bg-")) return rest;
  const ownBackground = /(^|\s)bg-/.test(rest);
  return `${ownBackground ? FOCUS_FILL : FOCUS[variant]} ${rest}`;
}

const SIZE = {
  default: "h-8 px-3 rounded-[7px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  sm: "h-7 gap-1.5 px-2.5 rounded-[7px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  xs: "h-6 gap-1 px-2 rounded-[5px] text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  lg: "h-9 px-4 rounded-[9px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
  icon: "size-8 rounded-[7px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]",
} satisfies Record<ButtonSize, string>;

const ICON_PADDING = {
  default: "px-2.5",
  sm: "px-2",
  xs: "px-1.5",
  lg: "px-3.5",
  icon: "",
} satisfies Record<ButtonSize, string>;

const GROWN = "gap-1.5 px-2.5";

export function Button(props: ButtonProps) {
  let view: ViewRef | null = null;
  cleanup(() => noteButtonRemoved(view));
  const keepsFieldFocus = KeepsFieldFocus();
  const preferFocus = dialogPreferredFocus();
  const icon = createButtonIconSlot();
  const hold = "tooltip" in props ? useAttachedHold() : null;
  const fitsFinger = SettingsButtons();
  const size = () => props.size ?? "default";
  const grown = () => size() === "xs" && fitsFinger();
  const variant = () => props.variant ?? "default";
  const classes = () =>
    [BASE, VARIANT[variant()], SIZE[grown() ? "sm" : size()], withFocusFill(variant(), props.class), grown() ? GROWN : icon.hasIcon() ? ICON_PADDING[size()] : ""].filter(Boolean).join(" ");
  const press = () => {
    if (!takesTooltipPress()) props.onPress?.();
  };
  const pressDown = () => focusOnPress(view);
  const focus = () => {
    noteButtonFocus(view);
    props.onFocus?.();
  };
  const blur = () => {
    noteButtonBlur(view);
    props.onBlur?.();
  };
  let state: ViewProps["accessibilityState"];
  const given = givenProps({
    get class() { return classes(); },
    get accessibilityState() {
      const disabled = props.disabled === true;
      const { pressed } = props;
      return state?.disabled === disabled && state.pressed === pressed ? state : state = { disabled, pressed };
    },
    get testID() { return props.testID; },
    get accessibilityLabel() { return props.accessibilityLabel ?? props.label; },
    get disabled() { return props.disabled; },
    get focusable() { return props.focusable; },
    get onPressDown() { return props.onPress && !keepsFieldFocus && props.focusable !== false ? pressDown : undefined; },
    get onPress() { return props.onPress ? press : undefined; },
    get onMouseLeave() { return props.onMouseLeave; },
    get delayLongPress() { return hold?.delay(); },
    get onTouchStartCapture() { return hold?.events.onTouchStartCapture; },
    get onTouchMoveCapture() { return hold?.events.onTouchMoveCapture; },
    get onTouchEndCapture() { return hold?.events.onTouchEndCapture; },
    get onTouchCancelCapture() { return hold?.events.onTouchCancelCapture; },
  });
  const take = (node: ViewRef) => {
    view = node;
    preferFocus(props.autoFocus ? { focus: () => node.focus(), available: () => props.disabled !== true } : null);
    props.ref?.(node);
  };
  const ref = "ref" in props ? take : plainRef(take);
  const body = () => (
    <View
      ref={ref}
      role="button"
      {...given}
      onFocus={focus}
      onBlur={blur}
      tooltip={props.tooltip}
    >
      {props.label === undefined ? <ButtonIconSlotProvider value={icon.slot}>{() => props.children}</ButtonIconSlotProvider> : <Text>{props.label}</Text>}
    </View>
  );
  return hold ? <AttachedHold.Provider value={hold.slot}>{body}</AttachedHold.Provider> : body();
}
