import { createMotion, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Dialog } from "nsh/base";

import { Icon } from "../icon";
import { InputEscapeAction } from "../input/input";
import { OverlayScroll } from "../overlay-scrollbar/overlay-scrollbar";

export const ENTER_DELAY_MS = 16;
export const ENTER_DURATION_MS = 200;
export const SHEET_EASING: [number, number, number, number] = [0.32, 0.72, 0, 1];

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
      class="size-8 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-interactive-hover"
    >
      <Icon name="close" class="size-4" />
    </View>
  );
}

function Sheet(props: MobileOverlayPanelProps) {
  const backdrop = createMotion({ initial: { opacity: 0 } });
  const sheet = createMotion({ initial: { translateY: windowSize().height } });
  let entered = false;
  const enter = (height: number) => {
    if (entered) return;
    entered = true;
    void backdrop.play({ delay: ENTER_DELAY_MS, duration: ENTER_DURATION_MS, easing: "easeOut", keyframes: { opacity: [0, 1] } });
    void sheet.play({ delay: ENTER_DELAY_MS, duration: ENTER_DURATION_MS, easing: SHEET_EASING, keyframes: { translateY: [height, 0] } });
  };
  const contentMaxHeight = () => props.contentMaxHeight ?? Math.min(windowSize().height * 0.7, 520);
  const closeButton = <CloseButton label={props.closeLabel ?? "Close"} onPress={props.onClose} />;
  return (
    <View class="absolute inset-0 items-center justify-end">
      <View testID="panel-overlay" class="absolute inset-0 bg-surface-overlay" style={backdrop.style} onPress={props.onClose} focusable={false} />
      <View
        testID="panel-sheet"
        class={`min-h-0 w-full max-w-lg rounded-t-xl border-x border-t border-oc-edge bg-surface-elevated text-surface-elevated-foreground ${props.class ?? ""}`}
        style={{ maxHeight: windowSize().height - 12, transform: sheet.transform }}
        onLayout={(event) => enter(event.bounds.size.height)}
      >
        {props.renderHeader ? (
          props.renderHeader(closeButton)
        ) : (
          <View testID="panel-header" class="flex-row items-center justify-between border-b border-oc-edge-muted py-2 ps-4 pe-3">
            <Text testID="panel-title" role="header" class="text-[13.5px] leading-[20px] font-semibold text-foreground">{props.title}</Text>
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
            <OverlayScroll fitContent class="min-h-0 shrink" scrollClass="w-full" contentClass={`pl-2 pr-[14px] pt-2 ${props.footer ? "pb-2" : "pb-4"}`}>
              {props.children}
            </OverlayScroll>
          </View>
        )}
        {props.footer ? <View testID="panel-footer" class="shrink-0 border-t border-oc-edge-muted px-3 py-2">{props.footer}</View> : null}
      </View>
    </View>
  );
}

export function MobileOverlayPanel(props: MobileOverlayPanelProps) {
  return (
    <Dialog
      testID={props.testID}
      open={props.open}
      animation="none"
      accessibilityLabel={props.title}
      onOpenChange={(event) => {
        if (!event.open) props.onClose();
      }}
      class="absolute inset-0"
    >
      {props.open ? <InputEscapeAction.Provider value={() => props.onClose()}><Sheet {...props} /></InputEscapeAction.Provider> : null}
    </Dialog>
  );
}
