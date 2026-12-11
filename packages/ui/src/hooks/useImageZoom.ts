import React from 'react';
import { flushSync } from 'react-dom';

import {
  IMAGE_VIEWPORT_PADDING,
  clampImageScale,
  doubleTapZoomScale,
  fitImageScale,
  isDoubleTap,
  wheelZoomFactor,
  type TapPoint,
} from '@/components/views/files/previews/imageZoom';

type Size = { width: number; height: number };

type ImageAnchorPoint = { imageX: number; imageY: number };

type ZoomAnchor = ImageAnchorPoint & { clientX: number; clientY: number };

type DragState = { pointerId: number; x: number; y: number; left: number; top: number };

type TouchPinch = { distance: number; scale: number; anchor?: ImageAnchorPoint };

type SingleTouch = { x: number; y: number; left: number; top: number; moved: boolean };

const TAP_MOVE_THRESHOLD_PX = 10;
const SYNTHETIC_DBLCLICK_GUARD_MS = 500;
const FIT_SNAP_EPSILON = 1.01;
const INTERACTIVE_CONTROL_SELECTOR = 'button, a, input, select, textarea, [role="button"]';

const touchDistance = (a: Touch, b: Touch): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

const isControlTarget = (target: EventTarget | null): boolean => (
  target instanceof Element && Boolean(target.closest(INTERACTIVE_CONTROL_SELECTOR))
);

const imagePointAt = (
  image: HTMLImageElement | null,
  natural: Size | null,
  clientX: number,
  clientY: number,
): ImageAnchorPoint | undefined => {
  if (!image || !natural || natural.width <= 0) return undefined;
  const rect = image.getBoundingClientRect();
  const rendered = (image.clientWidth || rect.width) / natural.width;
  if (rendered <= 0) return undefined;
  return {
    imageX: (clientX - rect.left - image.clientLeft) / rendered,
    imageY: (clientY - rect.top - image.clientTop) / rendered,
  };
};

const applyAnchorScroll = (
  element: HTMLElement | null,
  image: HTMLImageElement | null,
  anchor: ZoomAnchor | null,
) => {
  if (!anchor || !element || !image || image.naturalWidth <= 0) return;
  const rect = image.getBoundingClientRect();
  const rendered = (image.clientWidth || rect.width) / image.naturalWidth;
  if (rendered <= 0) return;
  element.scrollLeft += rect.left + image.clientLeft + anchor.imageX * rendered - anchor.clientX;
  element.scrollTop += rect.top + image.clientTop + anchor.imageY * rendered - anchor.clientY;
};

export function useImageZoom({
  natural,
  viewport,
  panViewport = viewport,
  viewportElement,
  gestureElement = viewportElement,
  imageRef,
  padding = IMAGE_VIEWPORT_PADDING,
  panPadding = padding,
  minScaleMode = 'absolute',
  enabled = true,
  resetKey,
}: {
  natural: Size | null;
  viewport: Size | null;
  panViewport?: Size | null;
  viewportElement: HTMLElement | null;
  gestureElement?: HTMLElement | null;
  imageRef: React.RefObject<HTMLImageElement | null>;
  padding?: number;
  panPadding?: number;
  minScaleMode?: 'absolute' | 'fit';
  enabled?: boolean;
  resetKey?: string | number;
}) {
  const [scaleState, setScaleState] = React.useState<{ key: string | number | undefined; value: number | null }>({
    key: resetKey,
    value: null,
  });
  const scale = scaleState.key === resetKey ? scaleState.value : null;
  const setScale = React.useCallback((next: number | null) => {
    setScaleState({ key: resetKey, value: next });
  }, [resetKey]);

  const [dragging, setDragging] = React.useState(false);
  const anchorRef = React.useRef<ZoomAnchor | null>(null);
  const dragRef = React.useRef<DragState | null>(null);
  const lastTouchToggleAtRef = React.useRef(0);

  React.useEffect(() => {
    anchorRef.current = null;
    dragRef.current = null;
    setDragging(false);
  }, [resetKey]);

  const fitScale = natural && viewport ? fitImageScale(natural, viewport, padding) : 1;
  const shownScale = scale ?? fitScale;
  const canPan = scale !== null && natural !== null && panViewport !== null && (
    natural.width * scale + panPadding * 2 > panViewport.width
    || natural.height * scale + panPadding * 2 > panViewport.height
  );

  const zoomTo = React.useCallback((
    nextScale: number,
    clientX: number,
    clientY: number,
    fixedAnchor?: ImageAnchorPoint,
  ) => {
    if (!natural) return;
    const clamped = clampImageScale(nextScale, fitScale, minScaleMode);
    if (
      minScaleMode === 'fit'
      && nextScale <= shownScale
      && clamped <= fitScale * FIT_SNAP_EPSILON
    ) {
      anchorRef.current = null;
      flushSync(() => setScale(null));
      return;
    }
    const point = fixedAnchor ?? imagePointAt(imageRef.current, natural, clientX, clientY);
    const nextAnchor = point ? { ...point, clientX, clientY } : null;
    if (clamped === scale) {
      applyAnchorScroll(viewportElement, imageRef.current, nextAnchor);
      return;
    }
    anchorRef.current = nextAnchor;
    flushSync(() => setScale(clamped));
  }, [fitScale, imageRef, minScaleMode, natural, scale, setScale, shownScale, viewportElement]);

  const zoomAtCenter = React.useCallback((nextScale: number) => {
    const element = viewportElement ?? gestureElement;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    zoomTo(nextScale, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }, [gestureElement, viewportElement, zoomTo]);

  const toggleDoubleTapZoom = React.useCallback((clientX: number, clientY: number) => {
    if (!natural) return;
    if (scale === null) {
      zoomTo(doubleTapZoomScale(fitScale), clientX, clientY);
      return;
    }
    anchorRef.current = null;
    setScale(null);
  }, [fitScale, natural, scale, setScale, zoomTo]);

  React.useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor || scale === null) return;
    applyAnchorScroll(viewportElement, imageRef.current, anchor);
  }, [imageRef, scale, viewportElement]);

  // external: https://github.com/facebook/react/issues/19651 React wheel and touch listeners are passive, so zoom uses native listeners.
  const gestureHandlersRef = React.useRef({
    zoomTo,
    toggleDoubleTapZoom,
    shownScale,
    fitScale,
    scale,
    canPan,
    natural,
    viewportElement,
    minScaleMode,
    setScale,
  });
  gestureHandlersRef.current = {
    zoomTo,
    toggleDoubleTapZoom,
    shownScale,
    fitScale,
    scale,
    canPan,
    natural,
    viewportElement,
    minScaleMode,
    setScale,
  };

  React.useEffect(() => {
    if (!enabled || !gestureElement) return;
    let touchCount = 0;
    let touchPinch: TouchPinch | null = null;
    let gestureBase: number | null = null;
    let singleTouch: SingleTouch | null = null;
    let lastTap: TapPoint | null = null;

    const startPinch = (first: Touch, second: Touch): TouchPinch => {
      const handlers = gestureHandlersRef.current;
      const midX = (first.clientX + second.clientX) / 2;
      const midY = (first.clientY + second.clientY) / 2;
      return {
        distance: touchDistance(first, second),
        scale: handlers.shownScale,
        anchor: imagePointAt(imageRef.current, handlers.natural, midX, midY),
      };
    };

    const seedSingleTouch = (touch: Touch, moved: boolean): SingleTouch => {
      const scroller = gestureHandlersRef.current.viewportElement;
      return {
        x: touch.clientX,
        y: touch.clientY,
        left: scroller?.scrollLeft ?? 0,
        top: scroller?.scrollTop ?? 0,
        moved,
      };
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const handlers = gestureHandlersRef.current;
      handlers.zoomTo(handlers.shownScale * wheelZoomFactor(event.deltaY, event.deltaMode), event.clientX, event.clientY);
    };
    const onTouchStart = (event: TouchEvent) => {
      touchCount = event.touches.length;
      if (event.touches.length === 1) {
        if (isControlTarget(event.target)) {
          singleTouch = null;
          lastTap = null;
          return;
        }
        singleTouch = seedSingleTouch(event.touches[0], false);
        return;
      }
      singleTouch = null;
      lastTap = null;
      if (event.cancelable) event.preventDefault();
      if (event.touches.length !== 2) {
        touchPinch = null;
        return;
      }
      touchPinch = startPinch(event.touches[0], event.touches[1]);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 1) {
        if (!singleTouch) return;
        const touch = event.touches[0];
        const dx = touch.clientX - singleTouch.x;
        const dy = touch.clientY - singleTouch.y;
        if (!singleTouch.moved && Math.hypot(dx, dy) > TAP_MOVE_THRESHOLD_PX) {
          singleTouch.moved = true;
          lastTap = null;
        }
        const handlers = gestureHandlersRef.current;
        if (handlers.canPan && handlers.viewportElement) {
          if (event.cancelable) event.preventDefault();
          handlers.viewportElement.scrollLeft = singleTouch.left - dx;
          handlers.viewportElement.scrollTop = singleTouch.top - dy;
        } else if (singleTouch.moved && event.cancelable) {
          event.preventDefault();
        }
        return;
      }
      if (event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const [first, second] = [event.touches[0], event.touches[1]];
      const distance = touchDistance(first, second);
      if (!touchPinch || touchPinch.distance <= 0) {
        if (distance > 0) touchPinch = startPinch(first, second);
        return;
      }
      gestureHandlersRef.current.zoomTo(
        touchPinch.scale * (distance / touchPinch.distance),
        (first.clientX + second.clientX) / 2,
        (first.clientY + second.clientY) / 2,
        touchPinch.anchor,
      );
    };
    const onTouchEnd = (event: TouchEvent) => {
      touchCount = event.touches.length;
      if (touchPinch && event.touches.length < 2) {
        touchPinch = null;
        const handlers = gestureHandlersRef.current;
        if (handlers.minScaleMode === 'fit' && handlers.scale !== null && handlers.scale <= handlers.fitScale * FIT_SNAP_EPSILON) {
          handlers.setScale(null);
        }
        if (event.touches.length === 1) {
          singleTouch = seedSingleTouch(event.touches[0], true);
        }
        return;
      }
      if (event.touches.length === 0 && singleTouch && !singleTouch.moved) {
        const changed = event.changedTouches[0];
        const point: TapPoint = {
          x: changed ? changed.clientX : singleTouch.x,
          y: changed ? changed.clientY : singleTouch.y,
          time: Date.now(),
        };
        singleTouch = null;
        if (isDoubleTap(lastTap, point)) {
          lastTap = null;
          lastTouchToggleAtRef.current = point.time;
          if (event.cancelable) event.preventDefault();
          gestureHandlersRef.current.toggleDoubleTapZoom(point.x, point.y);
        } else {
          lastTap = point;
        }
        return;
      }
      if (event.touches.length === 0) singleTouch = null;
    };
    const onTouchCancel = (event: TouchEvent) => {
      touchCount = event.touches.length;
      touchPinch = null;
      singleTouch = null;
      lastTap = null;
    };
    const onGestureStart = (event: GestureEvent) => {
      if (event.cancelable) event.preventDefault();
      gestureBase = touchCount > 0 ? null : gestureHandlersRef.current.shownScale;
    };
    const onGestureChange = (event: GestureEvent) => {
      if (event.cancelable) event.preventDefault();
      if (gestureBase === null) return;
      gestureHandlersRef.current.zoomTo(gestureBase * event.scale, event.clientX, event.clientY);
    };
    const onGestureEnd = (event: GestureEvent) => {
      if (event.cancelable) event.preventDefault();
      gestureBase = null;
      const handlers = gestureHandlersRef.current;
      if (handlers.minScaleMode === 'fit' && handlers.scale !== null && handlers.scale <= handlers.fitScale * FIT_SNAP_EPSILON) {
        handlers.setScale(null);
      }
    };

    gestureElement.addEventListener('wheel', onWheel, { passive: false });
    gestureElement.addEventListener('touchstart', onTouchStart, { passive: false });
    gestureElement.addEventListener('touchmove', onTouchMove, { passive: false });
    gestureElement.addEventListener('touchend', onTouchEnd, { passive: false });
    gestureElement.addEventListener('touchcancel', onTouchCancel, { passive: true });
    gestureElement.addEventListener('gesturestart', onGestureStart, { passive: false });
    gestureElement.addEventListener('gesturechange', onGestureChange, { passive: false });
    gestureElement.addEventListener('gestureend', onGestureEnd, { passive: false });
    return () => {
      gestureElement.removeEventListener('wheel', onWheel);
      gestureElement.removeEventListener('touchstart', onTouchStart);
      gestureElement.removeEventListener('touchmove', onTouchMove);
      gestureElement.removeEventListener('touchend', onTouchEnd);
      gestureElement.removeEventListener('touchcancel', onTouchCancel);
      gestureElement.removeEventListener('gesturestart', onGestureStart);
      gestureElement.removeEventListener('gesturechange', onGestureChange);
      gestureElement.removeEventListener('gestureend', onGestureEnd);
    };
  }, [enabled, gestureElement, imageRef]);

  const onPointerDown = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!canPan || event.pointerType !== 'mouse' || event.button !== 0) return;
    const element = event.currentTarget;
    const bounds = element.getBoundingClientRect();
    if (event.clientX - bounds.left >= element.clientWidth || event.clientY - bounds.top >= element.clientHeight) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
    setDragging(true);
  }, [canPan]);

  const onPointerMove = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
    event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
  }, []);

  const onPointerEnd = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  }, []);

  const onDoubleClick = React.useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (isControlTarget(event.target)) return;
    if (Date.now() - lastTouchToggleAtRef.current < SYNTHETIC_DBLCLICK_GUARD_MS) return;
    toggleDoubleTapZoom(event.clientX, event.clientY);
  }, [toggleDoubleTapZoom]);

  const reset = React.useCallback(() => {
    anchorRef.current = null;
    setScale(null);
  }, [setScale]);

  return {
    scale,
    setScale,
    fitScale,
    shownScale,
    canPan,
    dragging,
    zoomTo,
    zoomAtCenter,
    reset,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onDoubleClick,
    },
  };
}
