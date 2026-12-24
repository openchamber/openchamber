import { effect, ErrorBoundary, inputModality, keymap, Overlay, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

type SettingsInfoHintProps = {
  children: JSX.Element;
  className?: string;
  contentClassName?: string;
  testID?: string;
  triggerTestID?: string;
  popupTestID?: string;
};

export function SettingsInfoHint(props: SettingsInfoHintProps) {
  const reason = signal<"hover" | "focus" | "press" | null>(null);
  const anchor = signal<ViewRef | null>(null);
  const description = signal<ViewRef | null>(null);
  const contentFailed = signal(false);
  const visible = () => !contentFailed() && reason() !== null;
  const close = () => reason.set(null);
  effect(() => {
    if (visible()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });
  const press = () => reason.set(reason() === null ? "press" : null);
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const trigger = (withTooltip: boolean) => (
    <View
      testID={props.triggerTestID ?? partID("trigger")}
      class={`size-5 shrink-0 cursor-help items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring max-[1025px]:pointer-coarse:size-9 ${props.className ?? ""}`}
      role="button"
      accessible
      focusable
      ref={withTooltip ? (node) => anchor.set(node) : undefined}
      accessibilityLabel={t("settings.common.infoAria")}
      accessibilityState={{ expanded: reason() !== null }}
      accessibilityDescribedBy={withTooltip && visible() ? description() : null}
      onFocus={withTooltip ? () => {
        if (inputModality() === "keyboard") reason.set("focus");
      } : undefined}
      onBlur={withTooltip ? close : undefined}
      onMouseLeave={withTooltip ? () => {
        if (reason() === "hover") close();
      } : undefined}
      onPress={withTooltip ? press : undefined}
      tooltip={withTooltip ? (
        <TooltipContent
          testID={props.popupTestID ?? partID("popup")}
          open={visible()}
          sideOffset={8}
          class={`max-w-sm text-balance ${props.contentClassName ?? ""}`}
          onOpenChange={(open) => {
            if (open && reason() === null) reason.set("hover");
          }}
        >
          <ErrorBoundary fallback={() => {
            contentFailed.set(true);
            return null;
          }}>
            {() => (visible() ? (
              <View ref={(node) => description.set(node)}>
                {() => {
                  const child = props.children;
                  return typeof child === "string" || typeof child === "number" ? <Text>{child}</Text> : child;
                }}
              </View>
            ) : null)}
          </ErrorBoundary>
        </TooltipContent>
      ) : undefined}
    >
      <Icon name="information" testID={partID("icon")} class="pointer-events-none size-3.5" />
      {withTooltip && reason() !== null && anchor() ? (
        <Overlay anchor={anchor()} onPressOutside={close} class="pointer-events-none size-0" />
      ) : null}
    </View>
  );

  return <ErrorBoundary fallback={() => trigger(false)}>{() => trigger(true)}</ErrorBoundary>;
}
