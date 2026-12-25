import { cleanup, inputModality, platform, signal, Text } from "nsh";
import type { JSX, ViewProps } from "nsh";

import { useMarkOverRowPreview } from "./row-preview";
import { TooltipContent } from "./tooltip";

type TriggerBindings = Pick<ViewProps, "onBlur" | "onFocus" | "onLongPress" | "onMouseEnter" | "onMouseLeave" | "onPress" | "delayLongPress" | "tooltip">;

type SidebarRowMarkTooltipProps = {
  label: string;
  testID?: string;
  onPress?: ViewProps["onPress"];
  renderTrigger: (bindings: TriggerBindings) => JSX.Element;
};

const needsKeyboardHint = platform.os === "macos" || platform.os === "ios";
const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function SidebarRowMarkTooltip(props: SidebarRowMarkTooltipProps) {
  const reason = signal<"hint" | "keyboard" | "long-press" | null>(null);
  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(longPressTimer));

  const close = () => {
    clearTimeout(longPressTimer);
    reason.set(null);
  };
  const press: NonNullable<ViewProps["onPress"]> = (event) => {
    close();
    props.onPress?.(event);
  };

  return props.renderTrigger({
    ...useMarkOverRowPreview(),
    tooltip: (
      <TooltipContent
        testID={props.testID}
        side="top"
        sideOffset={6}
        open={reason() !== null}
        onOpenChange={(open) => {
          if (reason() === null || reason() === "hint") reason.set(open ? "hint" : null);
        }}
      >
        <Text>{props.label}</Text>
      </TooltipContent>
    ),
    onFocus: needsKeyboardHint ? () => {
      if (inputModality() === "keyboard") reason.set("keyboard");
    } : undefined,
    onBlur: needsKeyboardHint ? () => {
      if (reason() === "keyboard") close();
    } : undefined,
    get onPress() {
      return props.onPress ? press : undefined;
    },
    delayLongPress: touch ? 600 : undefined,
    onLongPress: touch ? () => {
      clearTimeout(longPressTimer);
      reason.set("long-press");
      longPressTimer = setTimeout(close, 1600);
    } : undefined,
  });
}
