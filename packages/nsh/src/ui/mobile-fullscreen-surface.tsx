import { cleanup, computed, keyboardFrame, platform, reduceMotion, safeAreaInsets, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, ViewStyle } from "nsh";
import { Dialog } from "nsh/base";

import { direction, t } from "../lib/i18n";
import { browserBackPressed } from "../mobile/browser-back";
import { Icon } from "./icon";
import { InputEscapeAction } from "./input/input";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { createEntered, ENTER_DELAY_MS, ENTER_DURATION_MS, moveBy, SHEET_EASING } from "./motion/enter-transition";

export type MobileFullscreenSurfaceProps = {
  open: boolean;
  onClose: () => void;
  onBrowserBack?: () => void;
  title?: JSX.Element;
  subtitle?: JSX.Element;
  trailing?: JSX.Element;
  disableEscapeDismiss?: boolean;
  headerless?: boolean;
  noHeaderBorder?: boolean;
  ariaLabel?: string;
  variant?: "fullscreen" | "dialog";
  dialogAlign?: "chat" | "app";
  chatInsets?: { left: number; right: number };
  children: JSX.Element;
  testID?: string;
};

const CONTENT_FALLBACK_MS = ENTER_DELAY_MS + ENTER_DURATION_MS + 80;
const CLOSE_BUTTON_CLASS = MOBILE_HEADER_BUTTON_CLASS.replace(
  "focus-visible:ring-2 focus-visible:ring-ring",
  "focus-visible:bg-interactive-hover",
);

function isStringChild(child: JSX.Element) {
  const boxed = Object(child);
  return boxed !== child && boxed instanceof String;
}

function SurfaceHeader(props: MobileFullscreenSurfaceProps) {
  return (
    <View class={`${MOBILE_HEADER_CLASS} ${props.noHeaderBorder ? "" : "border-b border-oc-edge"}`}>
      <View
        testID={props.testID && `${props.testID}-close`}
        role="button"
        class={CLOSE_BUTTON_CLASS}
        accessibilityLabel={t("mobile.surface.closeAria")}
        onPress={() => props.onClose()}
      >
        <Icon name="close" class="size-5" />
      </View>
      <View class="min-w-0 flex-1 px-1">
        {props.title ? (
          isStringChild(props.title)
            ? <Text testID={props.testID && `${props.testID}-title`} role="header" accessibilityLevel={2} class={`truncate ${MOBILE_HEADER_TITLE_CLASS}`}>{props.title}</Text>
            : props.title
        ) : null}
        {props.subtitle ? (
          isStringChild(props.subtitle)
            ? <Text testID={props.testID && `${props.testID}-subtitle`} class="truncate text-[12px] leading-[17px] text-muted-foreground">{props.subtitle}</Text>
            : props.subtitle
        ) : null}
      </View>
      {props.trailing ? <View class="shrink-0 flex-row items-center gap-1.5">{props.trailing}</View> : null}
    </View>
  );
}

function SurfaceLayer(props: MobileFullscreenSurfaceProps) {
  const insets = safeAreaInsets();
  const dialog = () => props.variant === "dialog";
  const animate = !reduceMotion();
  const { entered, enter } = createEntered(!animate);
  const content = createEntered(!animate);
  const ready = signal(!animate);
  const startX = () => windowSize().width * (direction() === "rtl" ? -1 : 1);
  const reveal = () => {
    if (untracked(ready)) return;
    ready.set(true);
    content.enter();
  };
  let placed = !animate;
  const place = () => {
    if (placed) return;
    placed = true;
    enter(reveal, 0);
  };
  if (animate) {
    const fallback = setTimeout(reveal, CONTENT_FALLBACK_MS);
    cleanup(() => clearTimeout(fallback));
  }

  const slide = (): ViewStyle => ({
    transform: [dialog() ? { scale: entered() ? 1 : 0.97 } : { translateX: entered() ? 0 : startX() }],
    ...moveBy("transform", ENTER_DURATION_MS, SHEET_EASING),
  });
  const padding = () => {
    const { top, right, bottom, left } = insets();
    const bottomSafe = platform.os === "android" ? bottom : 0;
    if (!dialog()) return { paddingTop: top, paddingRight: right, paddingBottom: bottomSafe, paddingLeft: left };
    const chat = props.dialogAlign !== "app" ? props.chatInsets : undefined;
    return {
      paddingTop: Math.max(16, top),
      paddingRight: Math.max(16, chat?.right ?? 0) + right,
      paddingBottom: 16 + bottomSafe,
      paddingLeft: Math.max(16, chat?.left ?? 0) + left,
    };
  };

  return (
    <View
      class={`absolute inset-0 ${dialog() ? "items-center justify-center" : ""}`}
      style={{ direction: direction(), bottom: keyboardFrame().height }}
    >
      {dialog() ? (
        <View
          testID={props.testID && `${props.testID}-backdrop`}
          class="absolute inset-0 bg-black/45"
          style={{ opacity: entered() ? 1 : 0, ...moveBy("opacity", ENTER_DURATION_MS, "ease-out") }}
          focusable={false}
          accessibilityElementsHidden
          onPress={() => props.onClose()}
        />
      ) : null}
      <View class="flex-1 w-full items-center justify-center" style={dialog()
        ? { ...padding(), pointerEvents: "box-none", opacity: entered() ? 1 : 0, ...moveBy("opacity", ENTER_DURATION_MS, "ease-out") }
        : { pointerEvents: "box-none" }}>
        <View
          testID={props.testID}
          onLayout={place}
          class={`w-full bg-background text-foreground antialiased ${dialog()
            ? "max-w-[720px] overflow-hidden rounded-2xl border border-oc-edge shadow-[0_24px_64px_rgba(0,0,0,0.32)]"
            : "h-full"}`}
          style={dialog()
            ? { ...slide(), height: Math.min(windowSize().height * 0.88, 860) }
            : { ...padding(), ...slide() }}
        >
          {props.headerless ? null : <SurfaceHeader {...props} />}
          <View class="min-h-0 flex-1 overflow-hidden">
            {ready() ? (
              <InputEscapeAction.Provider value={() => { if (!props.disableEscapeDismiss) props.onClose(); }}>
                <View class="h-full" style={{ opacity: content.entered() ? 1 : 0, ...moveBy("opacity", ENTER_DURATION_MS, "ease-out") }}>{props.children}</View>
              </InputEscapeAction.Provider>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

export function MobileFullscreenSurface(props: MobileFullscreenSurfaceProps) {
  const shown = computed(() => props.open);
  return (
    <Dialog
      open={shown()}
      animation="none"
      closeOnEscape={false}
      closeOnBackdropPress={false}
      closeOnSwipe={false}
      accessibilityLabel={props.ariaLabel}
      onCancel={() => {
        if (browserBackPressed()) (props.onBrowserBack ?? props.onClose)();
        else if (!props.disableEscapeDismiss) props.onClose();
      }}
      class="absolute inset-0"
    >
      {() => (shown() ? untracked(() => <SurfaceLayer {...props} />) : null)}
    </Dialog>
  );
}
