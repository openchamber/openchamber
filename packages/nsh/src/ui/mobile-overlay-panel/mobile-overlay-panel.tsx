import { computed, effect, keyboardFrame, platform, safeAreaInsets, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Dialog } from "nsh/base";

import { registerBackLayer } from "@/lib/mobileBackLayers";

import { touchType } from "../../host/touch-type";
import { holdDialogOpen } from "../dialog/open-dialogs";
import { Icon } from "../icon";
import { InputEscapeAction } from "../input/input";
import { KeepAliveVisible } from "../keep-alive/keep-alive";
import { createEntered, ENTER_DURATION_MS, moveBy, SHEET_EASING } from "../motion/enter-transition";
import { OverlayScroll } from "../overlay-scrollbar/overlay-scrollbar";
import { SettingsButtons } from "../settings-buttons";

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";

export type MobileOverlayPanelProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children?: JSX.Element;
  footer?: JSX.Element;
  subheader?: JSX.Element;
  renderHeader?: (closeButton: JSX.Element) => JSX.Element;
  scrollContent?: boolean;
  contentMaxHeight?: number;
  pointerOnlyBackdrop?: boolean;
  closeLabel?: string;
  class?: string;
  testID?: string;
};

function CloseButton(props: { label: string; onPress: () => void }) {
  return (
    <View
      testID="panel-close"
      role="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-interactive-hover pointer-coarse:size-9"
    >
      <Icon name="close" class="size-4" />
    </View>
  );
}

/**
 * The tallest a panel's content gets: React's `max-h-[min(70vh,520px)]` (or the panel's own cap),
 * and never past what the window leaves above the keyboard and under the status bar (mobile.css:
 * 100dvh minus the keyboard inset minus max(0.75rem, the top inset)) less the header with its line and
 * the sheet's own top edge: 50, or 54 with the 36 px close button of a touch screen.
 */
export function overlayContentMaxHeight(requested?: number) {
  const sheetMax = windowSize().height - keyboardFrame().height - Math.max(12, safeAreaInsets()().top);
  return Math.min(requested ?? Math.min(windowSize().height * 0.7, 520), sheetMax - (TOUCH ? 54 : 50));
}

function Sheet(props: MobileOverlayPanelProps) {
  const { entered, enter } = createEntered();
  const startY = signal<number | null>(null);
  const startFrom = (height: number) => {
    if (untracked(startY) !== null) return;
    startY.set(height);
    enter();
  };
  const insets = safeAreaInsets();
  const keyboard = () => keyboardFrame().height;
  // React keeps the sheet above the keyboard and under the status bar (mobile.css: 100dvh minus the
  // keyboard inset minus max(0.75rem, the top inset)); its footer clears the home indicator.
  const sheetMaxHeight = () => windowSize().height - keyboard() - Math.max(12, insets().top);
  const contentMaxHeight = () => overlayContentMaxHeight(props.contentMaxHeight);
  const closeButton = <CloseButton label={props.closeLabel ?? "Close"} onPress={props.onClose} />;
  const sheetLayer = props.pointerOnlyBackdrop && platform.os === "web" ? "relative z-10 " : "";
  return (
    <View class="absolute inset-0 items-center justify-end" style={{ paddingBottom: keyboard() }}>
      <View testID="panel-overlay" class="absolute inset-0 bg-surface-overlay" style={{ opacity: entered() ? 1 : 0, ...moveBy("opacity", ENTER_DURATION_MS, "ease-out") }} focusable={false}
        onPress={({ clickCount }) => {
          // The opening tap can send a compatibility click to the newly mounted backdrop.
          if (props.pointerOnlyBackdrop && platform.os === "web" && clickCount === 0) return;
          props.onClose();
        }} />
      <View
        testID="panel-sheet"
        class={`${sheetLayer}min-h-0 w-full max-w-lg rounded-t-xl border-x border-t border-oc-edge bg-surface-elevated text-surface-elevated-foreground ${props.class ?? ""}`}
        style={{ maxHeight: sheetMaxHeight(), paddingBottom: keyboard() > 0 || props.footer ? 0 : insets().bottom, transform: [{ translateY: entered() ? 0 : startY() ?? windowSize().height }], ...moveBy(entered() ? "transform" : "none", ENTER_DURATION_MS, SHEET_EASING) }}
        onLayout={(event) => startFrom(event.bounds.size.height)}
      >
        {props.renderHeader ? (
          props.renderHeader(closeButton)
        ) : (
          <View testID="panel-header" class="flex-row items-center justify-between border-b border-oc-edge-muted py-2 ps-4 pe-3">
            <Text testID="panel-title" role="header" class={`${touchType() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"} min-w-0 shrink font-semibold text-foreground`}>{props.title}</Text>
            {closeButton}
          </View>
        )}
        {props.subheader ? <View testID="panel-subheader" class="shrink-0 px-2 pt-2">{props.subheader}</View> : null}
        {props.scrollContent === false ? (
          <View testID="panel-content" class={`min-h-0 flex-1 px-2 pt-2 ${props.footer ? "pb-2" : "pb-4"}`} style={{ maxHeight: contentMaxHeight() }}>
            {props.children}
          </View>
        ) : (
          <View testID="panel-content" class="min-h-0 shrink" style={{ maxHeight: contentMaxHeight() }}>
            <OverlayScroll fitContent class="min-h-0 shrink pe-[6px]" scrollClass="w-full" contentClass={`px-2 pt-2 ${props.footer ? "pb-2" : "pb-4"}`}>
              {props.children}
            </OverlayScroll>
          </View>
        )}
        {props.footer ? <View testID="panel-footer" class="shrink-0 border-t border-oc-edge-muted px-3 pt-2" style={{ paddingBottom: keyboard() > 0 ? 8 : Math.max(8, insets().bottom) }}>{props.footer}</View> : null}
      </View>
    </View>
  );
}

export function MobileOverlayPanel(props: MobileOverlayPanelProps) {
  const visible = KeepAliveVisible();
  const open = () => visible() && props.open;
  const shown = computed(open);
  effect(() => {
    if (!shown()) return;
    const release = untracked(() => holdDialogOpen());
    const forget = registerBackLayer(() => props.onClose());
    return () => { forget(); release(); };
  });
  return (
    <Dialog
      testID={props.testID}
      open={shown()}
      animation="none"
      accessibilityLabel={props.title}
      onOpenChange={(event) => {
        if (visible() && !event.open) props.onClose();
      }}
      class="absolute inset-0"
    >
      {() => (shown() ? untracked(() => <SettingsButtons.Provider value={() => false}><InputEscapeAction.Provider value={() => props.onClose()}><Sheet {...props} /></InputEscapeAction.Provider></SettingsButtons.Provider>) : null)}
    </Dialog>
  );
}
