import { cleanup, createMotion, effect, PanResponder, reduceMotion, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import type { LayoutDirection } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { edgePress } from "./edge-press";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { expectChatGrowth } from "./motion/chat-width";
import { panelCloseMs, panelFade, panelFlight, REDUCED_FADE_MS } from "./motion/panel-spring";
import { ScrollableOverlay } from "./scrollable-overlay";

const CONTENT_WIDTH = 280;
const MIN_WIDTH = 264;
const MAX_WIDTH = 500;
const PEEK_EASING: [number, number, number, number] = [0.4, 0, 0.2, 1];

type PeekState = false | "in" | "out";

export type SidebarPeek = {
  state: PeekState;
  animationMs: number;
  overlayRef: { current: ViewRef | null };
  overlayHandlers: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onAnimationEnd: () => void;
  };
};

type LayoutAnimation = {
  begin: (durationMs: number) => void;
  hold: () => () => void;
  whenSettled: (callback: () => void) => () => void;
};

export type SidebarProps = {
  isOpen: boolean;
  isMobile: boolean;
  children: JSX.Element;
  className?: string;
  class?: string;
  topBar?: JSX.Element;
  headerHeight?: number;
  peek?: SidebarPeek;
  paneFocus?: { onFocusIn: () => void; onFocusOut: () => void };
  direction?: LayoutDirection;
  layoutAnimationMs?: number;
  layoutAnimation?: LayoutAnimation;
  onPublishedWidthChange?: (width: number, resizing: boolean) => void;
  testID?: string;
};

const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));

export const sidebarOpenWidth = (saved: number) => clamp(saved || CONTENT_WIDTH);

export function Sidebar(props: SidebarProps) {
  const sidebarWidth = select(useUIStore, (state) => state.sidebarWidth);
  const layoutAnimations = select(useUIStore, (state) => state.layoutAnimations);
  const laidOut = signal(props.isOpen);
  const open = () => props.isOpen && laidOut() && !props.isMobile;
  const peekState = () => props.isOpen || props.isMobile ? false : props.peek?.state ?? false;
  const visible = () => open() || peekState() !== false;
  const rtl = () => (props.direction ?? direction()) === "rtl";
  const animated = () => props.layoutAnimationMs !== 0 && layoutAnimations();
  const slides = () => animated() && !reduceMotion();
  const fades = () => !peekState() && slides();
  const storedWidth = () => sidebarOpenWidth(sidebarWidth());
  const liveWidth = signal<number | null>(null);
  const resizing = () => open() && liveWidth() !== null;
  const publishedWidth = () => open() ? liveWidth() ?? storedWidth() : storedWidth();
  const panelWidth = () => open() ? publishedWidth() : 0;
  const skipContent = signal(!props.isOpen);
  const motion = createMotion();
  const reducedFade = createMotion();
  let previousOpen = props.isOpen;
  let peeked = false;
  let previousWidth = panelWidth();
  let panel: ViewRef | undefined;
  let overlay: ViewRef | null = null;
  let startWidth = 0;
  let releaseHold: (() => void) | undefined;
  let leavingWithMotion = false;

  const clearDrag = () => {
    liveWidth.set(null);
    const release = releaseHold;
    releaseHold = undefined;
    release?.();
  };
  const finishDrag = () => {
    const width = liveWidth();
    if (width !== null && open()) useUIStore.getState().setSidebarWidth(clamp(width));
    clearDrag();
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: open,
    onPanResponderGrant: () => {
      if (!open()) return;
      startWidth = storedWidth();
      liveWidth.set(startWidth);
      releaseHold?.();
      releaseHold = props.layoutAnimation?.hold();
    },
    onPanResponderMove: (_event, gesture) => {
      if (resizing()) liveWidth.set(clamp(startWidth + gesture.dx * (rtl() ? -1 : 1)));
    },
    onPanResponderRelease: finishDrag,
    onPanResponderTerminate: finishDrag,
    onPanResponderTerminationRequest: () => false,
  });

  effect(() => {
    if (!open()) untracked(clearDrag);
  });

  effect(() => {
    const width = publishedWidth();
    const dragging = resizing();
    untracked(() => props.onPublishedWidthChange?.(width, dragging));
  });

  effect(() => {
    const next = props.isOpen;
    if (next === previousOpen) return;
    previousOpen = next;
    const ms = untracked(() => slides() ? panelCloseMs(storedWidth()) : 0);
    const coordinator = untracked(() => props.layoutAnimation);
    coordinator?.begin(ms);
    if (next) {
      const layOutFirst = untracked(() => slides() && skipContent()) && !peeked;
      skipContent.set(false);
      if (layOutFirst) {
        const frame = requestAnimationFrame(() => laidOut.set(true));
        return () => cancelAnimationFrame(frame);
      }
      laidOut.set(true);
      if (untracked(() => animated() && reduceMotion())) {
        reducedFade.opacity.set(0);
        void reducedFade.play({ duration: REDUCED_FADE_MS, easing: "easeOut", ignoreReduceMotion: true, keyframes: { opacity: [0, 1] } });
      }
      return;
    }
    laidOut.set(false);
    const skip = () => {
      if (!props.isOpen) skipContent.set(true);
    };
    if (coordinator) return coordinator.whenSettled(skip);
    if (ms === 0) {
      skip();
      return;
    }
    const timer = setTimeout(skip, ms);
    return () => clearTimeout(timer);
  });

  effect(() => {
    const width = panelWidth();
    const dragging = resizing();
    const growth = previousWidth - width;
    untracked(() => expectChatGrowth(growth, !dragging && slides() ? panelCloseMs(Math.abs(growth)) : 0));
    if (!dragging && untracked(slides) && Boolean(width) !== Boolean(previousWidth)) {
      panel?.animateLayout(panelFlight(width || previousWidth));
    }
    previousWidth = width;
  });

  effect(() => {
    const state = peekState();
    peeked = state !== false;
    const ms = props.peek?.animationMs ?? 0;
    const reduced = reduceMotion();
    const finishWithoutMotion = state === "out" && (leavingWithMotion || ms > 0);
    leavingWithMotion = state === "out" && ms > 0 && !reduced;
    motion.reset();
    if (state === false || ms <= 0 || reduced) {
      if (finishWithoutMotion) untracked(() => props.peek?.overlayHandlers.onAnimationEnd());
      return;
    }
    const offset = publishedWidth() * (rtl() ? 1 : -1);
    const entering = state === "in";
    let active = true;
    const from = entering ? { opacity: 0, translateX: offset } : { opacity: 1, translateX: 0 };
    const to = entering ? { opacity: 1, translateX: 0 } : { opacity: 0, translateX: offset };
    motion.opacity.set(from.opacity);
    motion.translateX.set(from.translateX);
    void motion.play({
      duration: ms,
      easing: PEEK_EASING,
      keyframes: { opacity: [from.opacity, to.opacity], translateX: [from.translateX, to.translateX] },
    }).then(({ finished }) => {
      if (!active || !finished || peekState() !== state) return;
      leavingWithMotion = false;
      props.peek?.overlayHandlers.onAnimationEnd();
    });
    return () => {
      active = false;
      motion.stop();
    };
  });

  effect(() => {
    const ref = props.peek?.overlayRef;
    if (!ref || props.isMobile) return;
    const node = overlay;
    ref.current = node;
    return () => { ref.current = null; };
  });

  cleanup(clearDrag);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const enterPeek = () => { if (peekState()) props.peek?.overlayHandlers.onPointerEnter(); };
  const leavePeek = () => { if (peekState()) props.peek?.overlayHandlers.onPointerLeave(); };

  return (
    <If when={!props.isMobile}>
      <View
        ref={(node) => { panel = node; }}
        testID={props.testID}
        class={cx("relative h-full shrink-0 flex-row bg-oc-shell", peekState() ? "z-[25] overflow-visible" : "overflow-hidden", props.class, props.className)}
        style={{ width: panelWidth(), minWidth: panelWidth(), maxWidth: panelWidth(), direction: props.direction }}
      >
        <View
          ref={(node) => {
            overlay = node;
            const ref = props.peek?.overlayRef;
            if (ref) ref.current = node;
          }}
          testID={part("pane")}
          role="region"
          disabled={!visible()}
          accessibilityElementsHidden={!visible()}
          class={cx(
            "h-full shrink-0 flex-col",
            peekState() ? "absolute start-0 top-0 z-[25] bg-oc-shell shadow-xl" :
              "relative z-10",
            fades() && "transition-opacity",
          )}
          style={{
            width: publishedWidth(),
            pointerEvents: !visible() || resizing() ? "none" : "auto",
            opacity: peekState() ? motion.opacity : open() && animated() && reduceMotion() ? reducedFade.opacity : Number(visible()),
            transform: peekState() ? [{ translateX: motion.translateX }] : undefined,
            ...(fades() ? panelFade(storedWidth(), open()) : undefined),
          }}
          onFocusIn={() => props.paneFocus?.onFocusIn()}
          onFocusOut={() => props.paneFocus?.onFocusOut()}
          onMouseEnter={enterPeek}
          onMouseLeave={leavePeek}
          onTouchStart={(event) => { if (event.pointerType === "touch") enterPeek(); }}
          onTouchEnd={(event) => { if (event.pointerType === "touch") leavePeek(); }}
          onTouchCancel={(event) => { if (event.pointerType === "touch") leavePeek(); }}
        >
          <View class={cx("min-h-0 flex-1 flex-col overflow-hidden", skipContent() && !visible() && "hidden")}>
            {props.topBar}
            <ScrollableOverlay outerClass="flex-1 min-h-0 pr-0" contentClass="min-h-0 flex-1" disableHorizontal>
              <ErrorBoundary>{props.children}</ErrorBoundary>
            </ScrollableOverlay>
          </View>
        </View>
      </View>
      <If when={open()}>
        <View
          {...edgePress}
          {...pan.panHandlers}
          testID={part("resize")}
          role="adjustable"
          accessibilityLabel={t("sidebar.resize.leftPanelAria")}
          class="group relative z-20 -me-1 mb-2 w-1 shrink-0"
          style={{ cursor: "col-resize", marginTop: props.headerHeight ?? 0 }}
        >
          <View testID={part("resize-grip")} class={cx("absolute inset-y-0 start-0 w-[3px] rounded-full transition-colors group-hover:bg-interactive-border/80", resizing() && "bg-interactive-border")} />
        </View>
      </If>
    </If>
  );
}
