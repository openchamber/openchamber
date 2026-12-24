import { ErrorBoundary, inputModality, Overlay, platform, signal, Text, View } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";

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

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function SettingsInfoHint(props: SettingsInfoHintProps) {
  const reason = signal<"hover" | "focus" | "touch" | "activation" | null>(null);
  const anchor = signal<ViewRef | null>(null);
  const description = signal<ViewRef | null>(null);
  const contentFailed = signal(false);
  const visible = () => !contentFailed() && reason() !== null && reason() !== "activation";
  const close = () => reason.set(null);
  const press: NonNullable<ViewProps["onPress"]> = (event) => {
    if (reason() !== null) close();
    else reason.set(touch && event.clickCount !== 0 ? "touch" : "activation");
  };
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
      captureKeys={withTooltip && reason() !== null ? ["escape"] : undefined}
      onKeyDown={withTooltip ? (event) => {
        if (event.key.toLowerCase() === "escape") close();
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
