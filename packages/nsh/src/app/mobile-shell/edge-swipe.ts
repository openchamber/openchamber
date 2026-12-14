import { platform, windowSize } from "nsh";
import type { GestureResponderEvent } from "nsh";

// React's useEdgeSwipe (apps/useEdgeSwipe.ts): a swipe that starts at an edge of the chat opens a
// drawer once the finger lifts. NSH has no nested horizontal scrollers in the chat column to hand
// the gesture to, so every edge start belongs to the drawer (React's 'drawer' owner).
const EDGE_ZONE = 32;
const ANDROID_EDGE_ZONE = 80;
const MIN_DISTANCE = 64;
const MAX_OFF_AXIS_RATIO = 0.7;

export type EdgeSwipeHandlers = {
  onTouchStart: (event: GestureResponderEvent) => void;
  onTouchEnd: (event: GestureResponderEvent) => void;
  onTouchCancel: () => void;
};

export function edgeSwipe(options: { onLeftEdgeSwipe: () => void; onRightEdgeSwipe: () => void; enabled?: () => boolean }): EdgeSwipeHandlers {
  let tracking = false;
  let fromLeftEdge = false;
  let startX = 0;
  let startY = 0;
  let finger = -1;
  const zone = () => (platform.os === "android" ? ANDROID_EDGE_ZONE : EDGE_ZONE);
  return {
    onTouchStart: (event) => {
      if (options.enabled?.() === false || event.touches.length !== 1) {
        tracking = false;
        return;
      }
      const touch = event.touches[0];
      const nearLeft = touch.pageX <= zone();
      const nearRight = touch.pageX >= windowSize().width - zone();
      tracking = nearLeft || nearRight;
      fromLeftEdge = nearLeft;
      startX = touch.pageX;
      startY = touch.pageY;
      finger = touch.identifier;
    },
    onTouchEnd: (event) => {
      if (!tracking) return;
      tracking = false;
      const touch = event.changedTouches.find((entry) => entry.identifier === finger) ?? event.changedTouches[0];
      if (!touch) return;
      const dx = touch.pageX - startX;
      const dy = touch.pageY - startY;
      if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dy) > Math.abs(dx) * MAX_OFF_AXIS_RATIO) return;
      if (fromLeftEdge && dx > 0) options.onLeftEdgeSwipe();
      else if (!fromLeftEdge && dx < 0) options.onRightEdgeSwipe();
    },
    onTouchCancel: () => {
      tracking = false;
    },
  };
}
