import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";
import type { GestureResponderEvent } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type ReturnToParentButtonProps = {
  sessionId: string | null;
  directory: string | undefined;
  hidden: boolean;
  openSession: (sessionId: string, directory: string | null) => void;
  registerParentSessionBack?: (handler: (() => void) | null) => void;
  parentSession?: { id: string; directory?: string | null; title?: string } | null;
  testID?: string;
};

const BUTTON_CLASS = "px-1.5 bg-surface-background/95 dark:bg-btn-outline-bg text-surface-elevated-foreground antialiased hover:bg-return-to-parent-hover active:bg-return-to-parent-active focus-visible:bg-return-to-parent-hover";

export function ReturnToParentButton(props: ReturnToParentButtonProps) {
  const parent = () => props.sessionId && !props.hidden ? props.parentSession : null;
  const goBack = () => {
    const session = parent();
    if (session) props.openSession(session.id, session.directory ?? null);
  };

  effect(() => {
    const register = props.registerParentSessionBack;
    if (!register) return;
    const session = parent();
    const open = props.openSession;
    register(session ? () => open(session.id, session.directory ?? null) : null);
    cleanup(() => register(null));
  });

  return () => parent() ? (
    <ParentButton testID={props.testID} title={parent()?.title} onPress={goBack} />
  ) : null;
}

function ParentButton(props: { testID?: string; title?: string; onPress: () => void }) {
  const hint = signal<"hover" | "focus" | "touch" | null>(null);
  let touchStart: GestureResponderEvent | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressPress = false;
  const close = () => {
    clearTimeout(closeTimer);
    suppressPress = false;
    hint.set(null);
  };
  const endTouch = () => {
    clearTimeout(holdTimer);
    touchStart = undefined;
    if (hint() === "touch") {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(close, 1600);
    }
  };
  cleanup(() => {
    clearTimeout(holdTimer);
    clearTimeout(closeTimer);
  });
  effect(() => {
    if (hint()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  return (
    <View
      class="absolute inset-s-3 top-3 z-20"
      focusable={false}
      onFocusIn={() => {
        if (inputModality() === "keyboard") hint.set("focus");
      }}
      onFocusOut={() => {
        if (hint() === "focus") close();
      }}
      onTouchStartCapture={(event) => {
        if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
        clearTimeout(holdTimer);
        suppressPress = false;
        touchStart = event;
        holdTimer = setTimeout(() => {
          clearTimeout(closeTimer);
          suppressPress = true;
          hint.set("touch");
        }, 600);
      }}
      onTouchMoveCapture={(event) => {
        if (touchStart && (Math.abs(event.pageX - touchStart.pageX) > 10 || Math.abs(event.pageY - touchStart.pageY) > 10)) {
          clearTimeout(holdTimer);
          touchStart = undefined;
        }
      }}
      onTouchEndCapture={endTouch}
      onTouchCancelCapture={endTouch}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="bottom"
          sideOffset={6}
          open={hint() !== null}
          onOpenChange={(open) => {
            if (hint() === null || hint() === "hover") hint.set(open ? "hover" : null);
          }}
        >
          <Text>{props.title?.trim()
            ? t("chat.container.returnToParent.titleNamed", { title: props.title })
            : t("chat.container.returnToParent.title")}</Text>
        </TooltipContent>
      }
    >
      <Button
        testID={props.testID}
        variant="outline"
        size="xs"
        onPress={() => {
          if (suppressPress) {
            suppressPress = false;
            return;
          }
          close();
          props.onPress();
        }}
        class={BUTTON_CLASS}
        accessibilityLabel={t("chat.container.returnToParent.aria")}
      >
        <Icon name="arrow-left" class="size-4 rtl:-scale-x-100" />
        <Text class="font-normal">{t("chat.container.returnToParent.label")}</Text>
      </Button>
    </View>
  );
}
