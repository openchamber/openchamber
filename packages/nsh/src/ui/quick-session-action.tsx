import { cleanup, effect, inputModality, keymap, signal, View } from "nsh";
import type { GestureResponderEvent, PressEvent } from "nsh";

import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { createApartHint } from "./hint-reach";
import { TooltipContent } from "./tooltip";

export type QuickSessionActionProps = {
  shortcut?: string;
  archiveLabel: string;
  deleteLabel: string;
  buttonSizeClass: string;
  iconSizeClass: string;
  onPointerDown: (event: GestureResponderEvent) => void;
  onMouseDown: (event: GestureResponderEvent) => void;
  onArchive: (event: PressEvent) => void;
  onDelete: (event: PressEvent) => void;
  shiftHeld?: boolean;
  tooltipOpen?: boolean;
  testID?: string;
};

const LONG_PRESS_DELAY = 600;
const LONG_PRESS_CLOSE_DELAY = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;

export function QuickSessionAction(props: QuickSessionActionProps) {
  const reason = signal<"hover" | "focus" | "long-press" | null>(null);
  const label = () => props.shiftHeld ? props.deleteLabel : props.archiveLabel;
  const shortcut = () => props.shiftHeld ? undefined : props.shortcut;
  const open = () => props.tooltipOpen ?? (reason() !== null);
  let hold: ReturnType<typeof setTimeout> | undefined;
  let dismiss: ReturnType<typeof setTimeout> | undefined;
  let start: { id: number; x: number; y: number } | undefined;
  let suppressPress = false;
  let mouseReleaseShift: boolean | undefined;

  const stopHold = () => {
    clearTimeout(hold);
    start = undefined;
  };

  const close = () => {
    clearTimeout(dismiss);
    reason.set(null);
  };

  cleanup(() => {
    stopHold();
    clearTimeout(dismiss);
  });

  effect(() => {
    if (open() && props.tooltipOpen === undefined) {
      cleanup(keymap.bind("escape", close));
    }
  });

  const apart = createApartHint();
  const pointerDown = (event: GestureResponderEvent) => {
    mouseReleaseShift = undefined;
    props.onPointerDown(event);
    if (event.pointerType === "mouse") props.onMouseDown(event);
    stopHold();
    close();
    apart.leave();
    suppressPress = false;
    if (event.pointerType === "mouse" || props.tooltipOpen !== undefined) return;
    start = { id: event.identifier, x: event.pageX, y: event.pageY };
    hold = setTimeout(() => {
      suppressPress = true;
      reason.set("long-press");
    }, LONG_PRESS_DELAY);
  };

  const pointerMove = (event: GestureResponderEvent) => {
    if (start?.id !== event.identifier) return;
    if (Math.abs(event.pageX - start.x) > LONG_PRESS_MOVE_TOLERANCE ||
        Math.abs(event.pageY - start.y) > LONG_PRESS_MOVE_TOLERANCE) stopHold();
  };

  const pointerEnd = () => {
    stopHold();
    if (reason() === "long-press") {
      clearTimeout(dismiss);
      dismiss = setTimeout(close, LONG_PRESS_CLOSE_DELAY);
    }
  };

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityDescription={open() ? shortcut() : undefined}
      class={`max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row items-center justify-center rounded-[7px] focus-visible:ring-2 focus-visible:ring-ring ${FOCUS_FILL} ${
        props.shiftHeld ? "text-destructive hover:text-destructive" : "text-muted-foreground hover:text-foreground"
      } ${props.buttonSizeClass}`}
      onMouseLeave={apart.leave}
      onTouchStart={pointerDown}
      onTouchMove={pointerMove}
      onTouchEnd={pointerEnd}
      onTouchCancel={pointerEnd}
      onMouseUp={(event) => {
        if (event.button === "left") mouseReleaseShift = event.modifiers.shift;
      }}
      onPress={(event) => {
        const releaseShift = mouseReleaseShift;
        mouseReleaseShift = undefined;
        if (suppressPress && event.clickCount > 0) {
          suppressPress = false;
          return;
        }
        close();
        const eventShift = event.clickCount === 0 ? event.modifiers.shift : releaseShift;
        if (props.shiftHeld || eventShift) props.onDelete(event);
        else props.onArchive(event);
      }}
      onFocus={() => {
        if (inputModality() !== "pointer") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={6}
          delay={400}
          apart={apart}
          open={open()}
          onOpenChange={(shown) => {
            if (props.tooltipOpen === undefined && (reason() === null || reason() === "hover")) {
              reason.set(shown ? "hover" : null);
            }
          }}
        >
          <TooltipLabelWithShortcut label={label()} shortcut={shortcut()} />
        </TooltipContent>
      }
    >
      <View accessibilityElementsHidden>
        <Icon
          testID={props.testID ? `${props.testID}-icon` : undefined}
          name={props.shiftHeld ? "delete-bin" : "archive"}
          class={props.iconSizeClass}
        />
      </View>
    </View>
  );
}
