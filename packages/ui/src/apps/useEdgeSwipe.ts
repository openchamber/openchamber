import React from 'react';


const EDGE_ZONE = 112;
const MIN_DISTANCE = 56;
const INTENT_DISTANCE = 8;
const MAX_OFF_AXIS_RATIO = 0.7;
const STRICT_MIN_DISTANCE = 140;
const STRICT_MAX_OFF_AXIS_RATIO = 0.4;

type Drag = (offset: number | null) => void;
export type DrawerDragRef = React.RefObject<Drag | null>;

// Keep pointer updates off the React render path. Only the committed state
// controls focus, navigation history and the lifetime of workspace tools.
export function useDrawerDrag(ref: React.RefObject<HTMLElement | null>, external?: DrawerDragRef, preview?: (value: boolean) => void): Drag {
  const drag = React.useCallback((offset: number | null) => {
    const drawer = ref.current;
    if (!drawer) return;
    if (offset === null) {
      drawer.removeAttribute('data-dragging');
      drawer.style.removeProperty('--drawer-offset');
      preview?.(false);
      return;
    }
    if (!drawer.hasAttribute('data-dragging')) {
      drawer.setAttribute('data-dragging', '');
      preview?.(true);
    }
    drawer.style.setProperty('--drawer-offset', `${offset}px`);
  }, [ref, preview]);
  React.useImperativeHandle(external ?? null, () => drag, [drag]);
  return drag;
}

interface EdgeSwipeOptions {
  onLeftEdgeSwipe?: () => void;
  onRightEdgeSwipe?: () => void;
  onLeftDrag?: Drag;
  onRightDrag?: Drag;
  tablet?: boolean;
  enabled?: boolean;
}

type GestureOwner = 'drawer' | 'content' | 'content-end';

const resolveGestureOwner = (target: EventTarget | null, container: HTMLElement, fromLeftEdge: boolean): GestureOwner => {
  const view = container.ownerDocument.defaultView;
  if (!view) return 'drawer';
  let contentEnd = false;
  for (let node = target instanceof view.Element ? target : null; node && node !== container; node = node.parentElement) {
    const range = node.scrollWidth - node.clientWidth;
    if (range <= 1) continue;
    const style = view.getComputedStyle(node);
    if (style.overflowX !== 'auto' && style.overflowX !== 'scroll') continue;
    const min = style.direction === 'rtl' ? -range : 0;
    const max = min + range;
    if (fromLeftEdge ? node.scrollLeft > min + 1 : node.scrollLeft < max - 1) return 'content';
    contentEnd = true;
  }
  return contentEnd ? 'content-end' : 'drawer';
};

export const useEdgeSwipe = (
  ref: React.RefObject<HTMLElement | null>,
  options: EdgeSwipeOptions,
): void => {
  const optionsRef = React.useRef(options);
  optionsRef.current = options;

  const enabled = options.enabled ?? true;
  const tablet = options.tablet ?? false;

  React.useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    // SAFETY: Native Capacitor shells inject this bridge; both accesses are optional for web builds.
    const platform = (window as typeof window & { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
    const edgeZone = tablet ? (platform === 'android' ? 80 : 32) : EDGE_ZONE;
    const ownerDocument = element.ownerDocument;

    let tracking = false;
    let fromLeftEdge = false;
    let owner: GestureOwner = 'drawer';
    let startX = 0;
    let startY = 0;
    let drag: Drag | undefined;
    let moving = false;

    const hasSelection = () => ownerDocument.getSelection()?.isCollapsed === false;
    const cancelSwipe = () => {
      tracking = false;
      if (moving) drag?.(null);
      moving = false;
      drag = undefined;
    };
    const onSelectionChange = () => {
      if (tracking && hasSelection()) cancelSwipe();
    };

    const onTouchStart = (event: TouchEvent) => {
      cancelSwipe();
      if (event.touches.length !== 1 || hasSelection()) return;
      const target = event.target;
      const composer = '[data-composer-slot], [data-chat-input="true"]';
      const focused = ownerDocument.activeElement;
      if (!tablet && ((element.contains(focused) && focused?.closest(composer))
        || (ownerDocument.defaultView && target instanceof ownerDocument.defaultView.Element && target.closest(composer)))) return;
      const touch = event.touches[0];
      const width = element.clientWidth;
      const nearLeft = touch.clientX <= edgeZone;
      const nearRight = touch.clientX >= width - edgeZone;
      fromLeftEdge = nearLeft;
      owner = (nearLeft || nearRight) ? resolveGestureOwner(event.target, element, fromLeftEdge) : 'drawer';
      const current = optionsRef.current;
      tracking = (nearLeft || nearRight) && owner !== 'content'
        && Boolean(fromLeftEdge ? current.onLeftEdgeSwipe : current.onRightEdgeSwipe);
      drag = fromLeftEdge ? current.onLeftDrag : current.onRightDrag;
      startX = touch.clientX;
      startY = touch.clientY;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!tracking) return;
      if (event.touches.length !== 1 || hasSelection() || event.defaultPrevented) return cancelSwipe();
      const dx = event.touches[0].clientX - startX;
      const dy = Math.abs(event.touches[0].clientY - startY);
      const distance = fromLeftEdge ? dx : -dx;
      if (!moving) {
        if (Math.max(Math.abs(dx), dy) < INTENT_DISTANCE) return;
        if (distance <= 0 || dy > distance * MAX_OFF_AXIS_RATIO) return cancelSwipe();
        // Leave native horizontal scrolling alone at a content boundary.
        if (owner === 'content-end' && distance < STRICT_MIN_DISTANCE) return;
        moving = true;
      }
      drag?.(fromLeftEdge ? Math.max(0, dx) : Math.min(0, dx));
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!tracking) return;
      cancelSwipe();
      if (hasSelection()) return;
      const touch = event.changedTouches[0];
      if (!touch) return;

      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const minDistance = owner === 'content-end' ? STRICT_MIN_DISTANCE : tablet ? 64 : MIN_DISTANCE;
      const maxOffAxisRatio = owner === 'content-end' ? STRICT_MAX_OFF_AXIS_RATIO : MAX_OFF_AXIS_RATIO;
      if (Math.abs(dx) < minDistance) return;
      if (Math.abs(dy) > Math.abs(dx) * maxOffAxisRatio) return;
      if (fromLeftEdge && dx <= 0) return;
      if (!fromLeftEdge && dx >= 0) return;

      if (fromLeftEdge) optionsRef.current.onLeftEdgeSwipe?.();
      else optionsRef.current.onRightEdgeSwipe?.();
    };

    element.addEventListener('touchstart', onTouchStart, { passive: true });
    if (!tablet) element.addEventListener('touchmove', onTouchMove, { passive: true });
    element.addEventListener('touchend', onTouchEnd, { passive: true });
    element.addEventListener('touchcancel', cancelSwipe, { passive: true });
    element.addEventListener('selectstart', cancelSwipe);
    ownerDocument.addEventListener('selectionchange', onSelectionChange);
    return () => {
      cancelSwipe();
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchend', onTouchEnd);
      element.removeEventListener('touchcancel', cancelSwipe);
      element.removeEventListener('selectstart', cancelSwipe);
      ownerDocument.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [enabled, ref, tablet]);
};
