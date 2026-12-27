import { cleanup, context, signal, split, View } from "nsh";
import type { GestureResponderEvent, ViewProps } from "nsh";

export const LONG_PRESS_DELAY = 600;
export const LONG_PRESS_CLOSE_DELAY = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;
const PRESS_AFTER_LIFT_MS = 50;

let lifted = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function liftTooltipHold() {
  clearTimeout(timer);
  lifted = true;
  timer = setTimeout(() => {
    lifted = false;
  }, PRESS_AFTER_LIFT_MS);
}

export function takesTooltipPress(): boolean {
  const taken = lifted;
  lifted = false;
  return taken;
}

export function TooltipPressable(props: ViewProps) {
  const [own, rest] = split(props, ["onPress", "tooltip", "children"]);
  return (
    <View
      {...rest}
      tooltip={own.tooltip}
      onPress={own.onPress ? (event) => {
        if (!takesTooltipPress()) own.onPress?.(event);
      } : undefined}
    >
      {own.children}
    </View>
  );
}

export function touchHold(controlled: () => boolean, closeOnLift?: () => boolean) {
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
    if (closeOnLift?.()) {
      open.set(false);
      return;
    }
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

type HoldSlot = { open: () => boolean; closesOnLift: () => boolean; attach: (ready: () => boolean) => () => void };

export const AttachedHold = context<HoldSlot | null>(null);

export function useAttachedHold(closeOnLift?: () => boolean) {
  let ready: (() => boolean) | undefined;
  const finger = touchHold(() => !ready?.(), closeOnLift);
  const slot: HoldSlot = {
    open: finger.open,
    closesOnLift: () => closeOnLift?.() === true,
    attach: (next) => {
      ready = next;
      return () => {
        if (ready === next) ready = undefined;
      };
    },
  };
  return { slot, events: finger.events, delay: () => (finger.open() ? LONG_PRESS_CLOSE_DELAY : LONG_PRESS_DELAY) };
}

export type TooltipViewProps = ViewProps & { closeOnLift?: boolean };

export function TooltipView(props: TooltipViewProps) {
  const [own, rest] = split(props, ["onPress", "onTouchStartCapture", "tooltip", "children", "closeOnLift"]);
  const hold = useAttachedHold(() => own.closeOnLift === true);
  return (
    <AttachedHold.Provider value={hold.slot}>
      {() => (
        <View
          {...rest}
          onPress={own.onPress ? (event) => {
            if (!takesTooltipPress()) own.onPress?.(event);
          } : undefined}
          delayLongPress={hold.delay()}
          onTouchStartCapture={(event) => {
            own.onTouchStartCapture?.(event);
            hold.events.onTouchStartCapture(event);
          }}
          onTouchMoveCapture={hold.events.onTouchMoveCapture}
          onTouchEndCapture={hold.events.onTouchEndCapture}
          onTouchCancelCapture={hold.events.onTouchCancelCapture}
          tooltip={own.tooltip}
        >
          <AttachedHold.Provider value={null}>{own.children}</AttachedHold.Provider>
        </View>
      )}
    </AttachedHold.Provider>
  );
}
