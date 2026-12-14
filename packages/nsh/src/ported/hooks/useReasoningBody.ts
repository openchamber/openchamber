import React from "react";
import type { Bounds, GestureResponderEvent, ScrollEvent, ScrollRef, ViewRef, WheelEvent } from "nsh";

export const REASONING_BODY_EXIT_MS = 200;

export type ReasoningScroll = { followEnd: boolean; top: number };

type Layout = { bounds: Bounds };

export function useReasoningBody(expanded: boolean, streaming: boolean, savedScroll?: ReasoningScroll) {
  const contentRef = React.useRef<ViewRef>(null);
  const scrollBoxRef = React.useRef<ScrollRef>(null);
  const [localScroll] = React.useState<ReasoningScroll>(() => ({ followEnd: true, top: 0 }));
  const scroll = savedScroll ?? localScroll;
  const [bodyOpen, setBodyOpen] = React.useState(false);
  const [clip, setClip] = React.useState(true);
  const touchStartY = React.useRef<number | null>(null);
  const contentHeight = React.useRef<number | null>(null);
  const viewportHeight = React.useRef<number | null>(null);
  const restorePending = React.useRef(false);

  React.useLayoutEffect(() => {
    setClip(true);
    const opening = setTimeout(() => {
      contentRef.current?.animateLayout({ type: "easeOut", duration: REASONING_BODY_EXIT_MS });
      setBodyOpen(expanded);
    }, 0);
    const release = expanded ? setTimeout(() => setClip(false), REASONING_BODY_EXIT_MS) : undefined;
    return () => {
      clearTimeout(opening);
      if (release !== undefined) clearTimeout(release);
    };
  }, [expanded]);

  const position = React.useCallback(() => {
    const node = scrollBoxRef.current;
    if (!streaming || !node || contentHeight.current === null || viewportHeight.current === null || viewportHeight.current === 0) return;
    const end = Math.max(0, contentHeight.current - viewportHeight.current);
    if (restorePending.current) {
      restorePending.current = false;
      node.scrollTo({ y: Math.min(end, scroll.top), animated: false });
    } else if (scroll.followEnd && Math.abs(end - scroll.top) > 1) {
      node.scrollTo({ y: end, animated: false });
    }
  }, [scroll, streaming]);

  React.useLayoutEffect(() => {
    restorePending.current = streaming && savedScroll !== undefined && !savedScroll.followEnd;
    if (streaming && !savedScroll) localScroll.followEnd = true;
    position();
  }, [localScroll, position, savedScroll, streaming]);

  const onContentLayout = React.useCallback(({ bounds }: Layout) => {
    contentHeight.current = bounds.size.height;
    position();
  }, [position]);

  const onScrollBoxLayout = React.useCallback(({ bounds }: Layout) => {
    viewportHeight.current = bounds.size.height;
    position();
  }, [position]);

  const onWheel = React.useCallback((event: WheelEvent) => {
    if (event.delta.y < 0) scroll.followEnd = false;
  }, [scroll]);

  const onTouchStart = React.useCallback((event: GestureResponderEvent) => {
    touchStartY.current = event.touches[0]?.pageY ?? null;
  }, []);

  const onTouchMove = React.useCallback((event: GestureResponderEvent) => {
    const startY = touchStartY.current;
    const touch = event.touches[0];
    if (startY !== null && touch && touch.pageY > startY + 4) scroll.followEnd = false;
  }, [scroll]);

  const onScroll = React.useCallback((event: ScrollEvent) => {
    if (restorePending.current || event.size.height === 0) return;
    const top = event.offset.y;
    const distanceToEnd = event.contentSize.height - event.size.height - top;
    if (distanceToEnd <= 2) scroll.followEnd = true;
    else if (top < scroll.top - 1) scroll.followEnd = false;
    scroll.top = top;
  }, [scroll]);

  return {
    contentRef,
    scrollBoxRef,
    contentStyle: { height: bodyOpen ? undefined : 0, overflow: clip ? "hidden" : "visible" } as const,
    onContentLayout,
    onScrollBoxLayout,
    onWheel,
    onTouchStart,
    onTouchMove,
    onScroll,
  };
}
