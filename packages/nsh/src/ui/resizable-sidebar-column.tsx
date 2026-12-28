import { keymap, PanResponder, signal, View } from "nsh";
import type { JSX } from "nsh";

import { edgePress } from "./edge-press";

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

export type ResizableSidebarColumnProps = {
  width: number;
  onWidthChange: (width: number) => void;
  clamp: (width: number) => number;
  defaultWidth: number;
  minWidth: number;
  minContentWidth: number;
  containerWidth?: number;
  label: string;
  class?: string;
  testID?: string;
  gripTestID?: string;
  children?: JSX.Element;
};

export function ResizableSidebarColumn(props: ResizableSidebarColumnProps) {
  const dragWidth = signal<number | null>(null);
  const measured = signal(0);
  const rtl = signal(false);
  let start = 0;
  let sign = 1;

  const width = () => dragWidth() ?? props.clamp(props.width);
  const fitWidth = (next: number) => {
    const clamped = props.clamp(next);
    const available = props.containerWidth ?? 0;
    return available > 0 ? Math.max(props.minWidth, Math.min(clamped, available - props.minContentWidth)) : clamped;
  };
  const finish = () => {
    const final = dragWidth();
    dragWidth.set(null);
    if (final !== null && final !== start) props.onWidthChange(final);
  };

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      start = measured() || width();
      sign = rtl() ? -1 : 1;
      dragWidth.set(start);
    },
    onPanResponderMove: (_event, gesture) => {
      const next = fitWidth(start + gesture.dx * sign);
      if (next !== dragWidth()) dragWidth.set(next);
    },
    onPanResponderRelease: finish,
    onPanResponderTerminate: finish,
  });

  const step = (towardEnd: number, size: number) => () => {
    const direction = rtl() ? -towardEnd : towardEnd;
    props.onWidthChange(fitWidth((measured() || width()) + direction * size));
  };
  let unbind: (() => void) | undefined;
  const bindKeys = () => {
    unbind?.();
    unbind = keymap.bind(
      {
        right: step(1, KEY_STEP),
        left: step(-1, KEY_STEP),
        "shift+right": step(1, KEY_STEP_LARGE),
        "shift+left": step(-1, KEY_STEP_LARGE),
        home: () => props.onWidthChange(fitWidth(props.minWidth)),
        end: () => props.onWidthChange(fitWidth(Number.POSITIVE_INFINITY)),
        enter: () => props.onWidthChange(fitWidth(props.defaultWidth)),
      },
      { forFocus: true, repeat: true },
    );
  };

  return (
    <View
      testID={props.testID}
      onLayout={({ bounds }) => measured.set(bounds.size.width)}
      class={`relative min-h-0 shrink flex-col ${props.class ?? ""}`}
      style={{ width: width(), minWidth: props.minWidth }}
    >
      {props.children}
      <View
        {...edgePress}
        onLayout={({ bounds }) => rtl.set(bounds.origin.x < (measured() || width()) / 2)}
        class="absolute inset-y-0 -end-[2px] z-20 w-[5px]"
      >
        <View
          testID={props.gripTestID}
          role="adjustable"
          accessibilityLabel={props.label}
          accessibilityValue={{ min: props.minWidth, max: props.clamp(Number.POSITIVE_INFINITY), now: width(), text: `${width()}` }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ actionName }) =>
            props.onWidthChange(fitWidth(width() + (actionName === "increment" ? KEY_STEP : -KEY_STEP)))
          }
          {...edgePress}
          focusable
          onFocus={bindKeys}
          onBlur={() => {
            unbind?.();
            unbind = undefined;
          }}
          onPress={(event) => {
            if (event.clickCount === 2) props.onWidthChange(props.defaultWidth);
          }}
          {...pan.panHandlers}
          style={{ cursor: "col-resize" }}
          class={`absolute inset-0 transition-colors hover:bg-resize-grip-hover focus-visible:bg-interactive-focus-ring ${dragWidth() !== null ? "bg-interactive-border" : ""}`}
        />
      </View>
    </View>
  );
}
