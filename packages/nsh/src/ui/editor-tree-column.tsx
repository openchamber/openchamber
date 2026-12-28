import { batch, effect, lifecycle, reduceMotion, signal, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX, ViewRef } from "nsh";
import { currentWindow } from "nsh/desktop";

import { clampContextEditorTreeWidth, useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import type { LayoutDirection } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { edgePress } from "./edge-press";
import { createSizeTransition, PANEL_EASING } from "./motion/size-transition";
import { desktopWindowsAvailable as desktopAvailable } from "../host/desktop-windows";

export type EditorTreeColumnProps = {
  visible: boolean;
  fill?: boolean;
  stretch?: boolean;
  side: "left" | "right";
  children: JSX.Element;
  layoutDirection?: LayoutDirection;
  testID?: string;
};

const EASING = `cubic-bezier(${PANEL_EASING.join(",")})` as const;

export function EditorTreeColumn(props: EditorTreeColumnProps) {
  const storedWidth = select(useUIStore, (state) => state.contextEditorTreeWidth);
  const liveWidth = signal<number | null>(null);
  const resizing = () => liveWidth() !== null;
  const width = () => liveWidth() ?? storedWidth();
  const stretched = () => props.visible && props.fill && props.stretch;
  const hasGrip = () => props.visible && !props.fill;
  const layoutDirection = () => props.layoutDirection ?? direction();
  const gripEdge = () => props.side === "left" ? "end-0" : "start-0";
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const win = desktopAvailable ? currentWindow() : null;
  let wasFocused = win?.state()?.focused;
  let pointer: number | null = null;
  let startX = 0;
  let startWidth = 0;
  let dragSign = 1;

  const commitWidth = (next: number) => useUIStore.getState().setContextEditorTreeWidth(next);
  const finish = () => {
    const finalWidth = liveWidth();
    if (finalWidth === null) return;
    pointer = null;
    batch(() => {
      commitWidth(finalWidth);
      liveWidth.set(null);
    });
  };

  const start = (event: GestureResponderEvent) => {
    pointer = event.identifier;
    startX = event.pageX;
    startWidth = storedWidth();
    dragSign = (props.side === "left" ? 1 : -1) * (layoutDirection() === "rtl" ? -1 : 1);
    liveWidth.set(startWidth);
    return true;
  };
  const move = (event: GestureResponderEvent) => {
    if (pointer === null) return;
    const touch = event.changedTouches.find(({ identifier }) => identifier === pointer);
    if (touch) liveWidth.set(clampContextEditorTreeWidth(startWidth + (touch.pageX - startX) * dragSign));
  };
  const end = (event: GestureResponderEvent) => {
    if (event.changedTouches.some(({ identifier }) => identifier === pointer)) finish();
  };

  effect(() => {
    const focused = win?.state()?.focused;
    const blurred = wasFocused === true && focused === false;
    wasFocused = focused;
    if (lifecycle() !== "active" || blurred || !hasGrip()) untracked(finish);
  });

  const columnWidth = () => stretched() ? "100%" as const : props.visible ? width() : 0;
  let column: ViewRef | null = null;
  createSizeTransition({
    size: columnWidth,
    view: () => column,
    duration: 200,
    bezier: PANEL_EASING,
    disabled: () => resizing() || props.stretch === true,
  });

  return (
    <View
      ref={(node) => { column = node; }}
      testID={props.testID}
      accessibilityElementsHidden={!props.visible}
      class={cx("relative h-full shrink-0 overflow-hidden bg-background", props.fill && (props.side === "left" ? "me-auto" : "ms-auto"))}
      style={{
        direction: layoutDirection(),
        width: columnWidth(),
        maxWidth: props.fill ? "100%" : undefined,
      }}
    >
      {hasGrip() && (
        <View
          testID={id("edge")}
          accessibilityElementsHidden
          class={`pointer-events-none absolute inset-y-0 z-20 w-px bg-border ${gripEdge()}`}
        />
      )}
      {hasGrip() && (
        <View
          {...edgePress}
          testID={id("grip")}
          role="adjustable"
          accessibilityLabel={t("contextPanel.actions.resizePanelAria")}
          accessibilityValue={{ min: clampContextEditorTreeWidth(0), max: clampContextEditorTreeWidth(Infinity), now: width() }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onStartShouldSetResponder={() => hasGrip() && !resizing()}
          onResponderGrant={start}
          onResponderMove={move}
          onResponderEnd={end}
          onResponderRelease={finish}
          onResponderTerminate={finish}
          onAccessibilityAction={({ actionName }) => {
            if (resizing() || (actionName !== "increment" && actionName !== "decrement")) return;
            commitWidth(clampContextEditorTreeWidth(storedWidth() + (actionName === "increment" ? 10 : -10)));
          }}
          class={cx("absolute top-0 z-20 h-full w-[3px] transition-colors hover:bg-resize-grip-hover", gripEdge(), resizing() && "bg-interactive-border")}
          style={{ cursor: "col-resize" }}
        />
      )}
      <View
        accessibilityElementsHidden={!props.visible}
        class={cx("relative z-10 h-full shrink-0", (resizing() || !props.visible) && "pointer-events-none")}
        style={{
          width: stretched() ? "100%" : width(),
          maxWidth: props.fill ? "100%" : undefined,
          opacity: props.visible ? 1 : 0,
          transitionProperty: reduceMotion() ? "none" : "opacity",
          transitionDuration: 200,
          transitionTimingFunction: EASING,
        }}
      >
        {props.children}
      </View>
    </View>
  );
}
