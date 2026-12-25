import { cleanup, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type BackgroundWorkButtonProps = {
  onClick: () => void;
  className?: string;
  shortcut?: string;
  disabled?: boolean;
  testID?: string;
  ref?: (view: ViewRef) => void;
};

const TOOLTIP_DELAY_MS = 750;
const LONG_PRESS_DELAY_MS = 600;
const LONG_PRESS_CLOSE_MS = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;
const SHORTCUT_PLATFORM = platform.os === "macos" || platform.os === "windows" ? platform.os : "other";

export function BackgroundWorkButton(props: BackgroundWorkButtonProps) {
  const reason = signal<"hover" | "focus" | "longPress" | null>(null);
  const focused = signal(false);
  const open = () => !props.disabled && reason() !== null;
  const label = () => t("chat.statusRow.background.action");
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const shortcut = () => props.shortcut
    ?? formatShortcutOnPlatform(getEffectiveShortcutCombo("background_session_work", overrides()), "Unassigned", SHORTCUT_PLATFORM);
  let touch: { id: number; x: number; y: number } | null = null;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressPress = false;

  const cancelHold = () => {
    clearTimeout(pressTimer);
    touch = null;
  };
  const close = () => {
    cancelHold();
    clearTimeout(closeTimer);
    suppressPress = false;
    reason.set(null);
  };
  cleanup(() => {
    cancelHold();
    clearTimeout(closeTimer);
  });
  effect(() => {
    if (props.disabled) close();
  });
  effect(() => {
    if (open()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  return (
    <View
      ref={props.ref}
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      disabled={props.disabled}
      class={`flex-row shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover ${props.className ?? ""}`}
      onPress={(event) => {
        if (props.disabled || (suppressPress && event.clickCount !== 0)) return;
        close();
        props.onClick();
      }}
      onFocus={() => {
        focused.set(true);
        if (inputModality() !== "pointer") reason.set("focus");
      }}
      onBlur={() => {
        focused.set(false);
        if (reason() === "focus") close();
      }}
      delayLongPress={LONG_PRESS_DELAY_MS}
      onTouchStart={(event) => {
        if (props.disabled || (event.pointerType !== "touch" && event.pointerType !== "pen")) {
          if (reason() === "longPress") close();
          return;
        }
        close();
        touch = { id: event.identifier, x: event.pageX, y: event.pageY };
        pressTimer = setTimeout(() => {
          suppressPress = true;
          reason.set("longPress");
        }, LONG_PRESS_DELAY_MS);
      }}
      onTouchMove={(event) => {
        if (touch?.id === event.identifier && (
          Math.abs(event.pageX - touch.x) > LONG_PRESS_MOVE_TOLERANCE || Math.abs(event.pageY - touch.y) > LONG_PRESS_MOVE_TOLERANCE
        )) cancelHold();
      }}
      onTouchEnd={(event) => {
        if (event.identifier !== touch?.id) return;
        cancelHold();
        if (reason() === "longPress") closeTimer = setTimeout(close, LONG_PRESS_CLOSE_MS);
      }}
      onTouchCancel={close}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={6}
          delay={TOOLTIP_DELAY_MS}
          disabled={props.disabled}
          open={open()}
          onOpenChange={(shown) => {
            if (touch || reason() === "longPress") return;
            if (shown) reason.set(focused() && inputModality() !== "pointer" ? "focus" : "hover");
            else close();
          }}
        >
          <View class="flex-row items-baseline">
            <Text class="min-w-0 shrink">{label()}</Text>
            {shortcut() ? <Text class="ms-2 text-muted-foreground">{shortcut()}</Text> : null}
          </View>
        </TooltipContent>
      }
    >
      <Image src={icons["arrow-up-double"]} accessibilityElementsHidden class="tint-current h-4 w-4" />
    </View>
  );
}
