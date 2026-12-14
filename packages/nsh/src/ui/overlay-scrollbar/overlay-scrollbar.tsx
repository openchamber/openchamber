import { cleanup, Scroll, signal, View } from "nsh";
import type { Bounds, JSX, ScrollRef } from "nsh";
import { Scrollbar } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";

export const TRACK_INSET = 8;
export const USER_INTENT_DURATION_MS = 1000;

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

// React's OverlayScrollbar reads useUIStore.alwaysShowScrollbars directly, so the persisted
// value and every later toggle reach its scrollbars. Read the same store here instead of a
// signal nothing wrote, which left Settings → General's switch without an effect on NSH.
export const alwaysShowScrollbars = select(useUIStore, (state) => state.alwaysShowScrollbars === true);

export type ScrollTargetBindings = {
  ref: (node: ScrollRef) => void;
  scrollbar: false;
  onScroll: (event: { offset: { x: number; y: number } }) => void;
  onScrollDragStart: () => void;
  onWheel: () => void;
  onLayout: (event: { bounds: Bounds }) => void;
};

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
  renderTarget?: (bindings: ScrollTargetBindings) => JSX.Element;
  followTargetBounds?: boolean;
  rtl?: boolean;
};

export function OverlayScroll(props: OverlayScrollProps) {
  const scroll = signal<ScrollRef | undefined>(undefined);
  const visible = signal(false);
  const bounds = signal<Bounds | undefined>(undefined);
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
  cleanup(clearHide);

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
      ? `absolute ${props.rtl ? "left-0" : "right-0"} w-2.5 items-center`
      : "absolute bottom-0 h-2.5 items-center";
  const barStyle = () => {
    const frame = props.followTargetBounds ? bounds() : undefined;
    if (frame) {
      const { origin, size } = frame;
      if (vertical()) {
        const start = TRACK_INSET + (props.verticalTrackStart ?? 0);
        return { left: origin.x + (props.rtl ? 0 : size.width - 10), top: origin.y + start, height: Math.max(0, size.height - start - TRACK_INSET) };
      }
      return { left: origin.x + TRACK_INSET, top: origin.y + size.height - 10, width: Math.max(0, size.width - 2 * TRACK_INSET) };
    }
    return vertical()
      ? { top: TRACK_INSET + (props.verticalTrackStart ?? 0), bottom: TRACK_INSET }
      : { left: TRACK_INSET, right: TRACK_INSET };
  };
  const thumbClass = () =>
    `rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors duration-150 hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100 ${
      vertical() ? "w-1 hover:w-1.5 active:w-1.5" : "h-1 hover:h-1.5 active:h-1.5"
    }`;

  const bindings: ScrollTargetBindings = {
    ref(node) {
      scroll.set(node);
      props.ref?.(node);
    },
    scrollbar: false,
    onScroll: event => onScroll(event.offset),
    onWheel: markIntent,
    onScrollDragStart: markIntent,
    onLayout: event => { if (props.followTargetBounds) bounds.set(event.bounds); },
  };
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
      {props.renderTarget ? props.renderTarget(bindings) : <Scroll
        {...bindings}
        horizontal={!vertical()}
        class={`${props.fitContent ? "min-h-0 shrink" : "flex-1"} ${props.scrollClass ?? ""}`}
        contentClass={props.contentClass}
      >
        {props.children}
      </Scroll>}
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
          thumbTestID={props.thumbTestID}
        />
      </View>
    </View>
  );
}
