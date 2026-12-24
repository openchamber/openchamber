import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { TooltipContent } from "./tooltip";

type RailButtonProps = {
  icon: IconName;
  labelKey: "contextPanel.window.show" | "contextPanel.window.returnHere";
  pressed?: true;
  tooltipSide: "left" | "top";
  onPress?: () => void;
  testID?: string;
};

export type DetachedPanelRailProps = {
  horizontal: boolean;
  showContextPanelWindow?: () => void;
  bringContextPanelBack?: () => void;
  testID?: string;
};

function RailButton(props: RailButtonProps) {
  const reason = signal<"native" | "focus" | "long-press" | null>(null);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let pointer: { id: number; x: number; y: number } | undefined;
  let suppressPress = false;

  const close = () => {
    clearTimeout(closeTimer);
    reason.set(null);
  };
  const finishLongPress = () => {
    if (reason() !== "long-press") return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 1600);
  };
  const stopHold = () => {
    clearTimeout(holdTimer);
    holdTimer = undefined;
    pointer = undefined;
  };
  cleanup(() => { stopHold(); clearTimeout(closeTimer); });
  effect(() => {
    if (reason() !== null) return keymap.bind("escape", close, { when: "always" });
  });

  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={t(props.labelKey)}
      accessibilityState={{ pressed: props.pressed }}
      class={`flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors ${props.pressed
        ? "bg-oc-selected text-interactive-selection-foreground focus-visible:bg-interactive-hover"
        : "text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"}`}
      onPress={({ clickCount }) => {
        if (clickCount > 0 && suppressPress) {
          suppressPress = false;
          return;
        }
        close();
        props.onPress?.();
      }}
      onFocus={() => {
        if (inputModality() !== "pointer") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      onTouchStart={(event) => {
        stopHold();
        suppressPress = false;
        if (event.pointerType === "mouse") return;
        clearTimeout(closeTimer);
        pointer = { id: event.identifier, x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => {
          suppressPress = true;
          reason.set("long-press");
        }, 600);
      }}
      onTouchMove={(event) => {
        if (pointer?.id !== event.identifier) return;
        if (Math.abs(event.pageX - pointer.x) > 10 || Math.abs(event.pageY - pointer.y) > 10) stopHold();
      }}
      onTouchEnd={(event) => {
        if (event.pointerType === "mouse") return;
        stopHold();
        finishLongPress();
      }}
      onTouchCancel={() => { stopHold(); finishLongPress(); }}
      tooltip={
        <TooltipContent
          testID={part("tooltip")}
          delay={150}
          side={props.tooltipSide}
          sideOffset={8}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "native") reason.set(open ? "native" : null);
          }}
        >
          <Text>{t(props.labelKey)}</Text>
        </TooltipContent>
      }
    >
      <Icon name={props.icon} class="size-[1.0625rem]" testID={part("icon")} />
    </View>
  );
}

export function DetachedPanelRail(props: DetachedPanelRailProps) {
  const side = () => props.horizontal ? "top" : "left";
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <View
      testID={props.testID}
      role="navigation"
      accessibilityLabel={t("contextRail.aria.rail")}
      class={`flex shrink-0 items-center justify-between ${props.horizontal
        ? "h-11 w-full flex-row px-2"
        : "h-full w-10 flex-col py-2 pe-1"}`}
    >
      <RailButton
        testID={part("show")}
        icon="external-link"
        labelKey="contextPanel.window.show"
        pressed
        tooltipSide={side()}
        onPress={props.showContextPanelWindow}
      />
      <RailButton
        testID={part("return")}
        icon="picture-in-picture-2"
        labelKey="contextPanel.window.returnHere"
        tooltipSide={side()}
        onPress={props.bringContextPanelBack}
      />
    </View>
  );
}
