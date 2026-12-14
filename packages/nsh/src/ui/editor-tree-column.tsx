import { batch, effect, lifecycle, reduceMotion, signal, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";
import { currentWindow } from "nsh/desktop";

import { clampContextEditorTreeWidth, useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import type { LayoutDirection } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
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

const EASING = "cubic-bezier(0.22,1,0.36,1)";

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

  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden={!props.visible}
      class={cx("relative h-full shrink-0 overflow-hidden bg-background", props.fill && (props.side === "left" ? "me-auto" : "ms-auto"))}
      style={{
        direction: layoutDirection(),
        width: stretched() ? "100%" : props.visible ? width() : 0,
        maxWidth: props.fill ? "100%" : undefined,
        transitionProperty: resizing() || props.stretch || reduceMotion() ? "none" : "width",
        transitionDuration: 200,
        transitionTimingFunction: EASING,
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
          testID={id("grip")}
          role="adjustable"
          focusable={false}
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
          class={cx("absolute top-0 z-20 h-full w-[3px] transition-colors hover:bg-interactive-border/80", gripEdge(), resizing() && "bg-interactive-border")}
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
