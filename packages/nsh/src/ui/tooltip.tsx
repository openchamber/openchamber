import { platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Tooltip as BaseTooltip } from "nsh/base";

import { FLOATING_SHADOW, FloatingEdges } from "./elevation";
import type { TooltipSide } from "./tooltip.states";

export const TOOLTIP_DELAY = 300;
const LONG_PRESS_DELAY = 600;
const LONG_PRESS_CLOSE_DELAY = 1600;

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
  class?: string;
  testID?: string;
  children?: JSX.Element;
};

const SURFACE = {
  label: "bg-oc-glass-tooltip border border-oc-edge",
  card: `bg-oc-glass-popover ${FLOATING_SHADOW}`,
};

const BLUR = { maskImage: "linear-gradient(#000, #000)" };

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

export function TooltipContent(props: TooltipContentProps) {
  const surface = () => props.surface ?? "label";
  const content = () => {
    const child = props.children;
    return Object(child) instanceof String ? <Text>{child}</Text> : child;
  };
  return (
    <BaseTooltip
      testID={props.testID}
      open={props.open}
      disabled={props.disabled}
      placement={props.side ?? "top"}
      align={props.align ?? "center"}
      offset={props.sideOffset ?? 0}
      delay={props.delay ?? TOOLTIP_DELAY}
      onOpenChange={({ open }) => props.onOpenChange?.(open)}
      class={`relative rounded-xl px-3 py-1.5 text-[12.5px] leading-[18px] text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] transition duration-[251ms] ease-out ${SURFACE[surface()]} ${props.showArrow ? "overflow-visible" : "overflow-hidden"} ${props.class ?? ""}`}
      style={BLUR}
      startingClass="opacity-0 scale-95"
      endingClass="opacity-0 scale-95 duration-[110ms] ease-in"
    >
      {content()}
      {surface() === "card" ? <FloatingEdges radius={12} /> : null}
      {props.showArrow ? <Arrow side={props.side ?? "top"} /> : null}
    </BaseTooltip>
  );
}

export type TooltipProps = TooltipContentProps & {
  content: JSX.Element;
  triggerClass?: string;
  triggerTestID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function Tooltip(props: TooltipProps) {
  const longPressOpen = signal(false);
  let closeTimer: number | undefined;
  const open = () => (props.open !== undefined ? props.open : longPressOpen() ? true : undefined);
  return (
    <View
      testID={props.triggerTestID}
      class={props.triggerClass}
      delayLongPress={LONG_PRESS_DELAY}
      onLongPress={
        touch && props.open === undefined
          ? () => {
              longPressOpen.set(true);
              if (closeTimer !== undefined) clearTimeout(closeTimer);
              closeTimer = setTimeout(() => longPressOpen.set(false), LONG_PRESS_CLOSE_DELAY);
            }
          : undefined
      }
      tooltip={
        <TooltipContent {...props} open={open()}>
          {props.content}
        </TooltipContent>
      }
    >
      {props.children}
    </View>
  );
}
