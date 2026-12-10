import { Scroll, signal, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";
import { Scrollbar } from "nsh/base";

export const TRACK_INSET = 8;
export const USER_INTENT_DURATION_MS = 1000;

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export const alwaysShowScrollbars = signal(false);

export type OverlayScrollProps = {
  axis?: "vertical" | "horizontal";
  fitContent?: boolean;
  minThumbSize?: number;
  hideDelayMs?: number;
  suppressVisibility?: boolean;
  userIntentOnly?: boolean;
  verticalTrackStart?: number;
  onThumbDragStart?: () => void;
  onScroll?: (offset: { x: number; y: number }) => void;
  ref?: (scroll: ScrollRef) => void;
  testID?: string;
  barTestID?: string;
  thumbTestID?: string;
  class?: string;
  scrollClass?: string;
  contentClass?: string;
  children?: JSX.Element;
};

export function OverlayScroll(props: OverlayScrollProps) {
  const scroll = signal<ScrollRef | undefined>(undefined);
  const visible = signal(false);
  let pointerOver = false;
  let dragging = false;
  let lastIntent = Number.NEGATIVE_INFINITY;
  let hideDeadline = 0;
  let hideTimer: number | null = null;

  const delay = () => props.hideDelayMs ?? 1000;
  const always = () => alwaysShowScrollbars();
  const shown = () => always() || visible();

  const clearHide = () => {
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
  };

  const scheduleHide = () => {
    if (always() || pointerOver || dragging || hideTimer !== null) return;
    const hide = () => {
      hideTimer = null;
      if (always() || pointerOver || dragging) return;
      const remaining = hideDeadline - Date.now();
      if (remaining > 0) hideTimer = setTimeout(hide, remaining);
      else visible.set(false);
    };
    hideTimer = setTimeout(hide, Math.max(hideDeadline - Date.now(), 0));
  };

  const markIntent = () => {
    lastIntent = Date.now();
  };

  const onScroll = (offset: { x: number; y: number }) => {
    props.onScroll?.(offset);
    const show =
      always() ||
      dragging ||
      (!props.suppressVisibility &&
        (pointerOver || !props.userIntentOnly || Date.now() - lastIntent <= USER_INTENT_DURATION_MS));
    if (!show) {
      visible.set(false);
      return;
    }
    hideDeadline = Date.now() + delay();
    visible.set(true);
    scheduleHide();
  };

  const onEnter = () => {
    pointerOver = true;
    if (props.suppressVisibility && !always()) return;
    hideDeadline = Date.now() + delay();
    clearHide();
    visible.set(true);
  };

  const onLeave = () => {
    pointerOver = false;
    if (props.suppressVisibility) return;
    hideDeadline = Date.now() + delay();
    scheduleHide();
  };

  const onDragStart = () => {
    dragging = true;
    markIntent();
    props.onThumbDragStart?.();
    hideDeadline = Number.POSITIVE_INFINITY;
    clearHide();
    visible.set(true);
  };

  const onDragEnd = () => {
    if (!dragging) return;
    dragging = false;
    hideDeadline = Date.now() + delay();
    scheduleHide();
  };

  const vertical = () => (props.axis ?? "vertical") === "vertical";
  const barClass = () =>
    vertical()
      ? "absolute right-0 w-2.5 items-center"
      : "absolute bottom-0 h-2.5 items-center";
  const barStyle = () =>
    vertical()
      ? { top: TRACK_INSET + (props.verticalTrackStart ?? 0), bottom: TRACK_INSET }
      : { left: TRACK_INSET, right: TRACK_INSET };
  const thumbClass = () =>
    `rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors duration-150 hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100 ${
      vertical() ? "w-1 hover:w-1.5 active:w-1.5" : "h-1 hover:h-1.5 active:h-1.5"
    }`;

  return (
    <View
      testID={props.testID}
      class={`relative min-h-0 ${props.class ?? ""}`}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onKeyDown={(event) => {
        if (SCROLL_KEYS.has(event.key)) markIntent();
      }}
    >
      <Scroll
        ref={(node: ScrollRef) => {
          scroll.set(node);
          props.ref?.(node);
        }}
        horizontal={!vertical()}
        scrollbar={false}
        class={`${props.fitContent ? "min-h-0 shrink" : "flex-1"} ${props.scrollClass ?? ""}`}
        contentClass={props.contentClass}
        onScroll={(event: { offset: { x: number; y: number } }) => onScroll(event.offset)}
        onWheel={markIntent}
        onScrollDragStart={markIntent}
      >
        {props.children}
      </Scroll>
      <View
        testID={props.barTestID}
        class={`${barClass()} transition-opacity duration-200 ease-in-out ${shown() ? "opacity-100" : "pointer-events-none opacity-0"}`}
        style={barStyle()}
        accessibilityElementsHidden
        onTouchStartCapture={onDragStart}
        onTouchEndCapture={onDragEnd}
        onTouchCancel={onDragEnd}
      >
        <Scrollbar
          scroll={scroll()}
          axis={props.axis ?? "vertical"}
          mode="always"
          minThumbLength={props.minThumbSize ?? 32}
          class={vertical() ? "h-full w-2.5 items-center" : "w-full h-2.5 items-center"}
          thumbClass={thumbClass()}
          testID={props.thumbTestID}
        />
      </View>
    </View>
  );
}
