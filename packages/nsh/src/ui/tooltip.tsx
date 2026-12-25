import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";
import { Tooltip as BaseTooltip } from "nsh/base";

import { menuOpen, MenuTooltipScope, tooltipBlockedByMenu } from "./dropdown-menu/menu-window-dismiss";
import { FLOATING_SHADOW } from "./elevation";
import { closeLingeringHints, createApartHint } from "./hint-reach";
import type { ApartHint, HintReach } from "./hint-reach";
import { InputEscapeAction } from "./input/input";
import { closeHintOnEscape } from "./tooltip-escape";
import { liftTooltipHold } from "./tooltip-hold";
import type { TooltipSide } from "./tooltip.states";

export { TooltipPressable } from "./tooltip-hold";

export const TOOLTIP_DELAY = 300;
const LONG_PRESS_DELAY = 600;
const LONG_PRESS_CLOSE_DELAY = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;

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
  const blocked = () => tooltipBlockedByMenu(scope);
  const surface = () => props.surface ?? "label";
  const dismissed = signal(false);
  const controlled = () => props.readOpen?.() ?? props.open;
  const closeDialog = InputEscapeAction();
  const reported = signal(false);
  const change = (open: boolean) => {
    if (open) {
      dismissed.set(false);
      if (!props.apart) closeLingeringHints();
    }
    reported.set(open);
    props.onOpenChange?.(open);
  };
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
      class={`relative rounded-xl ${props.reach ? "" : PADDING} text-[12.5px] leading-[18px] text-balance text-surface-elevated-foreground antialiased backdrop-blur-[22px] backdrop-saturate-[124%] dark:backdrop-blur-[26px] dark:backdrop-saturate-[116%] transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${SURFACE[surface()]} ${props.showArrow ? "overflow-visible" : "overflow-hidden"} ${props.class ?? ""}`}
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
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function useKeyboardHint() {
  const open = signal<boolean | undefined>(undefined);
  const dismiss = () => {
    if (open()) open.set(false);
  };
  effect(() => {
    if (open()) return keymap.bind("escape", dismiss, { when: "always", overFocused: true, passThrough: true });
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

function touchHold(controlled: () => boolean) {
  const open = signal(false);
  let start: { x: number; y: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  cleanup(() => {
    clearTimeout(holdTimer);
    clearTimeout(closeTimer);
  });
  const end = () => {
    clearTimeout(holdTimer);
    start = undefined;
    if (!held) return;
    held = false;
    liftTooltipHold();
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => open.set(false), LONG_PRESS_CLOSE_DELAY);
  };
  return {
    open,
    events: {
      onTouchStartCapture: (event: GestureResponderEvent) => {
        if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
        clearTimeout(holdTimer);
        clearTimeout(closeTimer);
        open.set(false);
        start = { x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => {
          if (controlled()) return;
          held = true;
          open.set(true);
        }, LONG_PRESS_DELAY);
      },
      onTouchMoveCapture: (event: GestureResponderEvent) => {
        if (!start) return;
        if (Math.abs(event.pageX - start.x) <= LONG_PRESS_MOVE_TOLERANCE && Math.abs(event.pageY - start.y) <= LONG_PRESS_MOVE_TOLERANCE) return;
        clearTimeout(holdTimer);
        start = undefined;
      },
      onTouchEndCapture: end,
      onTouchCancelCapture: end,
    },
  };
}

export function Tooltip(props: TooltipProps) {
  const apart = props.apart ? createApartHint() : undefined;
  const pressed = (event: GestureResponderEvent) => {
    props.reach?.hide();
    apart?.leave();
    finger.events.onTouchStartCapture(event);
  };
  const finger = touchHold(() => props.open !== undefined || props.hold === false);
  const open = () => {
    if (props.reach && !touch) return finger.open() || props.reach.open();
    return props.open !== undefined ? props.open : finger.open() ? true : undefined;
  };
  return (
    <View
      ref={props.reach?.triggerRef}
      onMouseEnter={props.reach?.trigger.onMouseEnter}
      onMouseLeave={props.reach?.trigger.onMouseLeave ?? apart?.leave}
      testID={props.triggerTestID}
      class={props.triggerClass}
      delayLongPress={finger.open() ? LONG_PRESS_CLOSE_DELAY : LONG_PRESS_DELAY}
      {...finger.events}
      onTouchStartCapture={pressed}
      tooltip={
        <TooltipContent {...props} apart={apart} open={open()}>
          {props.content}
        </TooltipContent>
      }
    >
      {props.children}
    </View>
  );
}
