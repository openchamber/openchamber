import { cleanup, computed, effect, Image, inputModality, keymap, signal, Text, View } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";

import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type KnowledgeBackButtonProps = {
  label: string;
  onClick: () => void;
  onHintFocus?: (owns: boolean) => void;
  testID?: string;
};

export type KnowledgeEntryViewProps = {
  backLabel: string;
  showBack?: boolean;
  meta: JSX.Element;
  actions?: JSX.Element;
  onClose: () => void;
  children: JSX.Element;
  testID?: string;
};

const HOVER_DELAY = 600;
const LONG_PRESS_DELAY = 600;
const LONG_PRESS_CLOSE_DELAY = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;

export function KnowledgeBackButton(props: KnowledgeBackButtonProps) {
  const open = signal(false);
  const focused = signal(false);
  let start: { identifier: number; x: number; y: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  let suppressPress = false;

  const closeTip = () => {
    clearTimeout(closeTimer);
    held = false;
    suppressPress = false;
    open.set(false);
  };
  const cancelHold = () => {
    clearTimeout(holdTimer);
    start = undefined;
  };
  const endHold = (event: GestureResponderEvent) => {
    if (event.pointerType === "mouse") return;
    if (start && start.identifier !== event.identifier) return;
    cancelHold();
    if (!held) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(closeTip, LONG_PRESS_CLOSE_DELAY);
  };
  cleanup(() => {
    clearTimeout(holdTimer);
    clearTimeout(closeTimer);
  });

  const ownsEscape = computed(() => focused() && open());
  effect(() => {
    props.onHintFocus?.(ownsEscape());
    if (ownsEscape()) {
      return keymap.bind("escape", closeTip, { when: "always", forFocus: true, overFocused: true });
    }
  });

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      class="-ms-1 size-6 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring"
      onPress={(event) => {
        if (suppressPress && event.clickCount !== 0) {
          suppressPress = false;
          return;
        }
        closeTip();
        props.onClick();
      }}
      onFocus={() => {
        focused.set(true);
        if (inputModality() === "keyboard") open.set(true);
      }}
      onBlur={() => {
        focused.set(false);
        if (!held) closeTip();
      }}
      onTouchStart={(event) => {
        if (event.pointerType === "mouse") return;
        cancelHold();
        if (held) closeTip();
        start = { identifier: event.identifier, x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => {
          held = true;
          suppressPress = true;
          open.set(true);
        }, LONG_PRESS_DELAY);
      }}
      onTouchMove={(event) => {
        if (start?.identifier !== event.identifier) return;
        if (Math.abs(event.pageX - start.x) > LONG_PRESS_MOVE_TOLERANCE || Math.abs(event.pageY - start.y) > LONG_PRESS_MOVE_TOLERANCE) {
          cancelHold();
        }
      }}
      onTouchEnd={endHold}
      onTouchCancel={endHold}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          delay={HOVER_DELAY}
          side="bottom"
          sideOffset={6}
          open={open()}
          onOpenChange={(next) => {
            if (!held) open.set(next);
          }}
        >
          <Text>{props.label}</Text>
        </TooltipContent>
      }
    >
      <Image src={icons["arrow-left-s"]} class="size-4 shrink-0 tint-current rtl:-scale-x-100" accessibilityElementsHidden />
    </View>
  );
}

export function KnowledgeEntryView(props: KnowledgeEntryViewProps) {
  const focused = signal(false);
  const hintFocused = signal(false);
  effect(() => {
    const hintOwnsEscape = props.showBack !== false && hintFocused();
    if (focused() && !hintOwnsEscape) return keymap.bind("escape", () => props.onClose(), { repeat: true, when: "always", overFocused: true });
  });

  return (
    <View
      testID={props.testID}
      class="h-full min-h-0 w-full max-w-[768px] flex-col"
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
    >
      <View class="min-h-7 shrink-0 flex-row items-center gap-1.5 pb-2">
        {props.showBack !== false ? (
          <KnowledgeBackButton
            label={props.backLabel}
            onClick={() => props.onClose()}
            onHintFocus={(owns) => hintFocused.set(owns)}
            testID={props.testID ? `${props.testID}-back` : undefined}
          />
        ) : null}
        <View class="min-w-0 flex-1">{props.meta}</View>
        {props.actions ? <View class="-me-1 shrink-0 flex-row items-center gap-0.5">{props.actions}</View> : null}
      </View>
      <View class="min-h-0 flex-1">{props.children}</View>
    </View>
  );
}
