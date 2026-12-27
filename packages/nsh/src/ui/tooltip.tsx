import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX, ViewProps } from "nsh";
import { Tooltip as BaseTooltip } from "nsh/base";

import { inPage } from "../web/page/seam";
import { menuOpen, MenuTooltipScope, tooltipBlockedByMenu } from "./dropdown-menu/menu-window-dismiss";
import { FLOATING_SHADOW } from "./elevation";
import { closeLingeringHints, createApartHint } from "./hint-reach";
import type { ApartHint, HintReach } from "./hint-reach";
import { InputEscapeAction } from "./input/input";
import { closeFocusedHintOnEscape, closeHintOnEscape } from "./tooltip-escape";
import { AttachedHold, LONG_PRESS_CLOSE_DELAY, LONG_PRESS_DELAY, touchHold } from "./tooltip-hold";
import type { TooltipSide } from "./tooltip.states";

export { TooltipPressable, TooltipView } from "./tooltip-hold";

export const TOOLTIP_DELAY = 300;

export type TooltipContentProps = {
  side?: TooltipSide;
  align?: "start" | "center" | "end";
  sideOffset?: number;
  surface?: "label" | "card";
  showArrow?: boolean;
  open?: boolean;
  delay?: number;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  reach?: HintReach;
  apart?: ApartHint;
  class?: string;
  testID?: string;
  children?: JSX.Element;
};

const PADDING = "px-3 py-1.5";
const SURFACE = {
  label: "bg-oc-glass-tooltip border border-oc-edge",
  card: `bg-oc-glass-popover ${FLOATING_SHADOW}`,
};

function Arrow(props: { side: TooltipSide }) {
  const place = {
    top: "bottom-[-6px] rotate-180",
    bottom: "top-[-6px]",
    left: "right-[-9px] rotate-90",
    right: "left-[-9px] -rotate-90",
  }[props.side];
  const centered = props.side === "top" || props.side === "bottom" ? "self-center" : "top-1/2 -mt-[3px]";
  return (
    <View class={`pointer-events-none absolute h-1.5 w-3 overflow-hidden ${place} ${centered}`}>
      <View class="absolute left-[1.757px] top-[1.757px] size-[8.485px] rotate-45 border border-oc-edge bg-surface-elevated" />
    </View>
  );
}

export function TooltipContent(props: TooltipContentProps & { readOpen?: () => boolean | undefined }) {
  const scope = MenuTooltipScope();
  const surface = () => props.surface ?? "label";
  const dismissed = signal(false);
  const hold = AttachedHold();
  const blocked = () => tooltipBlockedByMenu(scope) && !(hold?.closesOnLift() && hold.open());
  if (hold) cleanup(hold.attach(() => (hold.closesOnLift() || !tooltipBlockedByMenu(scope)) && !props.disabled));
  const controlled = () => (hold?.open() ? true : props.readOpen?.() ?? props.open);
  const closeDialog = InputEscapeAction();
  const redrawnWhileOpen = props.reach ? untracked(props.reach.open) : false;
  const reported = signal(redrawnWhileOpen);
  const change = (open: boolean) => {
    if (open) {
      dismissed.set(false);
      if (!props.apart) closeLingeringHints();
    }
    reported.set(open);
    props.onOpenChange?.(open);
  };
  props.reach?.attach(change);
  effect(() => {
    if (controlled() === false) dismissed.set(false);
  });
  const shown = computed(() => reported() && controlled() !== false && !blocked() && !props.disabled);
  effect(() => {
    if (!shown()) return;
    return closeHintOnEscape(() => {
      if (props.reach) {
        props.reach.hide();
        return;
      }
      dismissed.set(true);
      change(false);
    }, closeDialog);
  });
  const wanted = () => reported() || controlled() === true;
  const exits = signal(0);
  let kept = false;
  const holdsContent = computed(() => {
    exits();
    kept ||= wanted();
    return kept;
  });
  const content = () => {
    if (!holdsContent()) return null;
    const child = props.children;
    return Object(child) instanceof String ? <Text>{child}</Text> : child;
  };
  // The menu's open state is read here, in the tooltip's own render, and not while its element is
  // built: a component is called where its element is written, so reading it there made every
  // scope holding a tooltip re-render whenever a menu opened, which rebuilt and closed the menu.
  return () => (
    <BaseTooltip
      testID={props.testID}
      open={blocked() || dismissed() ? false : controlled() ?? props.apart?.open()}
      disabled={blocked() || props.disabled}
      placement={props.side ?? "top"}
      align={props.align ?? "center"}
      offset={props.sideOffset ?? 0}
      delay={props.delay ?? TOOLTIP_DELAY}
      onOpenChange={({ open }) => {
        if (props.reach) props.reach.ask(open, change);
        else if (props.apart) props.apart.ask(open, props.delay ?? TOOLTIP_DELAY, change);
        else change(open);
      }}
      onClose={() => {
        if (untracked(wanted)) return;
        kept = false;
        exits.update((count) => count + 1);
      }}
      class={`relative rounded-xl ${props.reach ? "" : PADDING} text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px] text-balance text-surface-elevated-foreground antialiased backdrop-blur-[22px] backdrop-saturate-[124%] dark:backdrop-blur-[26px] dark:backdrop-saturate-[116%] transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${SURFACE[surface()]} ${props.showArrow ? "overflow-visible" : "overflow-hidden"} ${props.class ?? ""}`}
      startingClass="opacity-0 scale-95"
      endingClass="opacity-0 scale-95 duration-[110ms] ease-in"
    >
      {props.reach && holdsContent() ? <View ref={props.reach.hintRef} class={`pointer-events-auto ${PADDING}`} {...props.reach.hint}>{content()}</View> : content()}
      {props.showArrow ? <Arrow side={props.side ?? "top"} /> : null}
    </BaseTooltip>
  );
}

export type TooltipProps = Omit<TooltipContentProps, "apart"> & {
  apart?: boolean;
  content: JSX.Element;
  triggerClass?: string;
  triggerTestID?: string;
  hold?: boolean;
  renderTrigger?: (bindings: TooltipTriggerBindings) => JSX.Element;
  closeOnLift?: boolean;
};

type TooltipTriggerBindings = Pick<ViewProps, "ref" | "onMouseEnter" | "onMouseLeave" | "delayLongPress" | "onTouchStartCapture" | "onTouchMoveCapture" | "onTouchEndCapture" | "onTouchCancelCapture" | "tooltip">;

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function useKeyboardHint() {
  const open = signal<boolean | undefined>(undefined);
  const dismiss = () => {
    if (open()) open.set(false);
  };
  effect(() => {
    if (open()) return closeFocusedHintOnEscape(dismiss);
  });
  return {
    open,
    dismiss,
    events: {
      onFocusIn: () => {
        if (inputModality() === "keyboard") open.set(true);
      },
      onFocusOut: dismiss,
      onMouseEnter: () => {
        if (open() === false) open.set(undefined);
      },
      onMouseLeave: dismiss,
    },
  };
}

// Keep the web header hint on the interactive view that receives pointer and focus events.
export function useWebHeaderTooltip() {
  const open = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(timer);
    open.set(false);
  };
  cleanup(() => clearTimeout(timer));
  effect(() => {
    if (menuOpen()) {
      close();
      return;
    }
    if (open()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });
  return {
    open: () => platform.os === "web" ? open() : undefined,
    close,
    events: platform.os === "web" ? {
      onMouseEnter: () => {
        clearTimeout(timer);
        if (!menuOpen()) timer = setTimeout(() => open.set(true), TOOLTIP_DELAY);
      },
      onMouseLeave: close,
      onTouchStart: close,
      onFocus: () => {
        if (!menuOpen() && inputModality() === "keyboard") open.set(true);
      },
      onBlur: close,
    } : {},
  };
}

// The trigger's side of a tooltip, for a view that must carry it itself rather than sit inside
// `Tooltip`'s own view: a submenu trigger, whose root `Submenu` makes the menu item.
export function useTooltipTrigger(props: TooltipProps) {
  const longPressOpen = signal(false);
  let closeTimer: number | undefined;
  const open = () => (props.open !== undefined ? props.open : longPressOpen() ? true : undefined);
  return {
    delayLongPress: LONG_PRESS_DELAY,
    onLongPress: () =>
      touch && props.open === undefined
        ? () => {
            longPressOpen.set(true);
            if (closeTimer !== undefined) clearTimeout(closeTimer);
            closeTimer = setTimeout(() => longPressOpen.set(false), LONG_PRESS_CLOSE_DELAY);
          }
        : undefined,
    tooltip: () => (
      <TooltipContent {...props} apart={undefined} open={open()}>
        {props.content}
      </TooltipContent>
    ),
  };
}

export function Tooltip(props: TooltipProps) {
  const apart = props.apart ? createApartHint() : undefined;
  const pressed = (event: GestureResponderEvent) => {
    props.reach?.hide();
    apart?.leave();
    finger.events.onTouchStartCapture(event);
  };
  const finger = touchHold(() => props.open !== undefined || props.hold === false, () => props.closeOnLift === true);
  const open = () => {
    if (props.reach && !touch) return finger.open() || props.reach.open();
    return props.open !== undefined ? props.open : finger.open() ? true : undefined;
  };
  const hint = () => (
    <TooltipContent {...props} apart={apart} open={open()}>
      {props.content}
    </TooltipContent>
  );
  const tooltip = inPage() ? hint : hint();
  const events: Omit<TooltipTriggerBindings, "tooltip"> = {
    ref: props.reach?.triggerRef,
    onMouseEnter: props.reach?.trigger.onMouseEnter,
    onMouseLeave: props.reach?.trigger.onMouseLeave ?? apart?.leave,
    ...finger.events,
    onTouchStartCapture: pressed,
    get delayLongPress() {
      return finger.open() ? LONG_PRESS_CLOSE_DELAY : LONG_PRESS_DELAY;
    },
  };
  if (props.renderTrigger) return props.renderTrigger({ ...events, tooltip, get delayLongPress() { return events.delayLongPress; } });
  return (
    <View {...events} tooltip={tooltip} testID={props.triggerTestID} class={props.triggerClass}>
      {props.children}
    </View>
  );
}
