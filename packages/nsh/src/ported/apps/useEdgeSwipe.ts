import { platform } from "nsh";
import React from "react";

const EDGE_ZONE = 32;
const ANDROID_EDGE_ZONE = 80;
const MIN_DISTANCE = 64;
const MAX_OFF_AXIS_RATIO = 0.7;
const STRICT_MIN_DISTANCE = 140;
const STRICT_MAX_OFF_AXIS_RATIO = 0.4;

export type GestureOwner = "drawer" | "content" | "content-end";

export type EdgeTouchPoint = { readonly pageX: number; readonly pageY: number };

export type EdgeTouchEvent = {
  readonly touches: readonly EdgeTouchPoint[];
  readonly changedTouches: readonly EdgeTouchPoint[];
};

export type EdgeSwipeOptions = {
  onLeftEdgeSwipe?: () => void;
  onRightEdgeSwipe?: () => void;
  enabled?: boolean;
  gestureOwner?: (event: EdgeTouchEvent, fromLeftEdge: boolean) => GestureOwner;
};

export type EdgeSwipeHandlers = {
  onLayout: (event: { readonly bounds: { readonly size: { readonly width: number } } }) => void;
  onTouchStart: (event: EdgeTouchEvent) => void;
  onTouchEnd: (event: EdgeTouchEvent) => void;
  onTouchCancel: () => void;
  onSelectionChange: (event: { readonly text: string; readonly dragging: boolean }) => void;
};

type Gesture = {
  enabled: boolean;
  tracking: boolean;
  fromLeftEdge: boolean;
  owner: GestureOwner;
  startX: number;
  startY: number;
  width: number;
  selected: boolean;
};

export const useEdgeSwipe = (options: EdgeSwipeOptions): EdgeSwipeHandlers => {
  const optionsRef = React.useRef(options);
  optionsRef.current = options;
  const enabled = options.enabled ?? true;
  const gesture = React.useRef<Gesture>({
    enabled, tracking: false, fromLeftEdge: false, owner: "drawer", startX: 0, startY: 0, width: 0, selected: false,
  });

  React.useEffect(() => {
    const state = gesture.current;
    state.enabled = enabled;
    state.tracking = false;
    return () => {
      state.enabled = false;
      state.tracking = false;
    };
  }, [enabled]);

  return React.useMemo<EdgeSwipeHandlers>(() => {
    const state = gesture.current;
    const edgeZone = platform.os === "android" ? ANDROID_EDGE_ZONE : EDGE_ZONE;
    const cancelSwipe = () => {
      state.tracking = false;
    };
    return {
      onLayout: ({ bounds }) => {
        state.width = bounds.size.width;
      },
      onSelectionChange: ({ text, dragging }) => {
        state.selected = text.length > 0;
        if (dragging || state.selected) cancelSwipe();
      },
      onTouchCancel: cancelSwipe,
      onTouchStart: (event) => {
        if (!state.enabled || event.touches.length !== 1 || state.selected) {
          state.tracking = false;
          return;
        }
        const touch = event.touches[0];
        const nearLeft = touch.pageX <= edgeZone;
        const nearRight = touch.pageX >= state.width - edgeZone;
        state.fromLeftEdge = nearLeft;
        state.owner = (nearLeft || nearRight) ? optionsRef.current.gestureOwner?.(event, nearLeft) ?? "drawer" : "drawer";
        state.tracking = (nearLeft || nearRight) && state.owner !== "content";
        state.startX = touch.pageX;
        state.startY = touch.pageY;
      },
      onTouchEnd: (event) => {
        if (!state.enabled || !state.tracking) return;
        state.tracking = false;
        if (state.selected) return;
        const touch = event.changedTouches[0];
        if (!touch) return;

        const dx = touch.pageX - state.startX;
        const dy = touch.pageY - state.startY;
        const strict = state.owner === "content-end";
        const minDistance = strict ? STRICT_MIN_DISTANCE : MIN_DISTANCE;
        const maxOffAxisRatio = strict ? STRICT_MAX_OFF_AXIS_RATIO : MAX_OFF_AXIS_RATIO;
        if (Math.abs(dx) < minDistance) return;
        if (Math.abs(dy) > Math.abs(dx) * maxOffAxisRatio) return;
        if (state.fromLeftEdge && dx <= 0) return;
        if (!state.fromLeftEdge && dx >= 0) return;

        if (state.fromLeftEdge) optionsRef.current.onLeftEdgeSwipe?.();
        else optionsRef.current.onRightEdgeSwipe?.();
      },
    };
  }, []);
};
