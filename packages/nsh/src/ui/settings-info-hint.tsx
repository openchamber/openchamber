import { effect, ErrorBoundary, inputModality, keymap, Overlay, platform, signal, Text, View } from "nsh";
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

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function SettingsInfoHint(props: SettingsInfoHintProps) {
  const open = signal(false);
  const focused = signal(false);
  const anchor = signal<ViewRef | null>(null);
  const description = signal<ViewRef | null>(null);
  const contentFailed = signal(false);
  const visible = () => !contentFailed() && open();
  const close = () => open.set(false);
  const focusAsWebButton = () => {
    if (!touch) anchor()?.focus();
  };
  const press = () => {
    focusAsWebButton();
    open.set(!open());
  };
  effect(() => {
    const alsoClosesSettings = !focused();
    if (open()) return keymap.bind("escape", close, { when: "always", overFocused: true, passThrough: alsoClosesSettings });
  });
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const keepAnchor = (node: ViewRef) => anchor.set(node);
  const focusGained = () => {
    focused.set(true);
    if (inputModality() === "keyboard") open.set(true);
  };
  const focusLost = () => {
    focused.set(false);
    close();
  };

  const trigger = (withTooltip: boolean) => {
    const onFocus = withTooltip ? focusGained : undefined;
    const onBlur = withTooltip ? focusLost : undefined;
    const onMouseLeave = withTooltip ? close : undefined;
    const onPress = withTooltip ? press : undefined;
    return (
      <View
        testID={props.triggerTestID ?? partID("trigger")}
        class={`size-5 shrink-0 cursor-help items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring max-[1025px]:pointer-coarse:size-9 ${props.className ?? ""}`}
        role="button"
        accessible
        focusable
        ref={keepAnchor}
        accessibilityLabel={t("settings.common.infoAria")}
        accessibilityState={{ expanded: open() }}
        accessibilityDescribedBy={withTooltip && visible() ? description() : null}
        onFocus={onFocus}
        onBlur={onBlur}
        onMouseLeave={onMouseLeave}
        onPress={onPress}
        tooltip={withTooltip ? (
          <TooltipContent
            testID={props.popupTestID ?? partID("popup")}
            open={visible()}
            sideOffset={8}
            class={`max-w-sm text-balance ${props.contentClassName ?? ""}`}
            onOpenChange={(hovered) => {
              if (hovered) open.set(true);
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
        {withTooltip && open() && anchor() ? (
          <Overlay anchor={anchor()} onPressOutside={close} class="pointer-events-none size-0" />
        ) : null}
      </View>
    );
  };

  return <ErrorBoundary fallback={() => trigger(false)}>{() => trigger(true)}</ErrorBoundary>;
}
