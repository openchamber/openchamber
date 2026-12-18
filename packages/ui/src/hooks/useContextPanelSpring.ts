import React from 'react';
import { holdLayoutTransition, prefersReducedMotion } from '@/lib/layoutAnimation';
import { PANEL_FLIGHT_TIMEOUT_MS, panelFrameLoop, panelOpacity, PanelSpring, panelSpringDuration } from '@/lib/motion/panelSpring';
import { afterDelay } from '@/lib/timing/afterDelay';

const resolveClosedPx = (closedSize: string): number => {
  if (closedSize.endsWith('rem')) {
    const doc = globalThis.document;
    const rootFontSize = doc ? parseFloat(getComputedStyle(doc.documentElement).fontSize) || 16 : 16;
    return parseFloat(closedSize) * rootFontSize;
  }
  const parsed = parseFloat(closedSize);
  return Number.isFinite(parsed) ? parsed : 0;
};

interface UseContextPanelSpringParams {
  panelRef: React.RefObject<HTMLElement | null>;
  cardRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  isVertical: boolean;
  isResizing: boolean;
  disabled: boolean;
  coverChanged: boolean;
  size: number;
  closedSize: string;
  gutterSize: string;
  layoutAnimationMs: number;
  sizeFromDragRef: React.RefObject<boolean>;
}

export interface ContextPanelSpringHandle {
  stopFlight: (releaseHold?: boolean) => void;
  snapForDragStart: (size: number) => void;
  snapAfterDrag: (finalSize: number, open: boolean) => void;
  writeDragSize: (next: number) => void;
}

export const useContextPanelSpring = ({
  panelRef,
  cardRef,
  isOpen,
  isVertical,
  isResizing,
  disabled,
  coverChanged,
  size,
  closedSize,
  gutterSize,
  layoutAnimationMs,
  sizeFromDragRef,
}: UseContextPanelSpringParams): ContextPanelSpringHandle => {
  const closedSpringRef = React.useRef<PanelSpring | null>(null);
  const sizeSpringRef = React.useRef<PanelSpring | null>(null);
  const stopFlightRef = React.useRef<(() => void) | null>(null);
  const cancelFlightTimerRef = React.useRef<(() => void) | null>(null);
  const releaseFlightHoldRef = React.useRef<(() => void) | null>(null);
  const closedPxRef = React.useRef(0);
  const springMountedRef = React.useRef(false);
  const prevOpenRef = React.useRef(isOpen);
  const prevSizeRef = React.useRef(size);
  const lastClosedSizeKeyRef = React.useRef<string | null>(null);
  const lastCardSizeCssRef = React.useRef<string | null>(null);
  const lastCardOpacityRef = React.useRef<string | null>(null);

  const stopFlight = React.useCallback((releaseHold = true) => {
    stopFlightRef.current?.();
    stopFlightRef.current = null;
    cancelFlightTimerRef.current?.();
    cancelFlightTimerRef.current = null;
    if (releaseHold) {
      releaseFlightHoldRef.current?.();
      releaseFlightHoldRef.current = null;
    }
  }, []);

  const writeDragSize = React.useCallback((next: number) => {
    const panel = panelRef.current;
    const card = cardRef.current;
    if (!panel || !card) return;
    const property = isVertical ? 'height' : 'width';
    const nextCardSize = `calc(${next}px - ${gutterSize})`;
    panel.style[property] = `min(${next}px, 100%)`;
    card.style[property] = nextCardSize;
    lastCardSizeCssRef.current = nextCardSize;
  }, [cardRef, gutterSize, isVertical, panelRef]);

  const paintSpring = React.useCallback(() => {
    const panel = panelRef.current;
    const card = cardRef.current;
    const closedSpring = closedSpringRef.current;
    const sizeSpring = sizeSpringRef.current;
    if (!panel || !card || !closedSpring || !sizeSpring) return;

    const property = isVertical ? 'height' : 'width';
    const closed = Math.min(1, Math.max(0, closedSpring.value / 100));
    const openPx = sizeSpring.value;

    if (closed >= 1) {
      panel.style[property] = closedSize;
    } else if (closed <= 0) {
      panel.style[property] = `min(${Math.round(openPx)}px, 100%)`;
    } else {
      const px = closedPxRef.current + (openPx - closedPxRef.current) * (1 - closed);
      panel.style[property] = `min(${px.toFixed(2)}px, 100%)`;
    }

    const nextCardSize = `calc(${Math.round(openPx)}px - ${gutterSize})`;
    if (lastCardSizeCssRef.current !== nextCardSize) {
      lastCardSizeCssRef.current = nextCardSize;
      card.style[property] = nextCardSize;
    }

    const nextOpacity = panelOpacity(closed);
    if (lastCardOpacityRef.current !== nextOpacity) {
      lastCardOpacityRef.current = nextOpacity;
      card.style.opacity = nextOpacity;
    }
  }, [cardRef, closedSize, gutterSize, isVertical, panelRef]);

  const snapForDragStart = React.useCallback((currentSize: number) => {
    stopFlight(true);
    closedSpringRef.current?.snap(0);
    sizeSpringRef.current?.snap(currentSize);
    paintSpring();
  }, [paintSpring, stopFlight]);

  const snapAfterDrag = React.useCallback((finalSize: number, open: boolean) => {
    const panel = panelRef.current;
    const card = cardRef.current;
    if (open) {
      sizeSpringRef.current?.snap(finalSize);
      closedSpringRef.current?.snap(0);
      writeDragSize(finalSize);
      if (card) card.style.opacity = '';
      lastCardOpacityRef.current = '';
    } else if (panel && card) {
      const property = isVertical ? 'height' : 'width';
      const nextCardSize = `calc(${finalSize}px - ${gutterSize})`;
      panel.style[property] = closedSize;
      card.style[property] = nextCardSize;
      card.style.opacity = '0';
      lastCardSizeCssRef.current = nextCardSize;
      lastCardOpacityRef.current = '0';
    }
  }, [cardRef, closedSize, gutterSize, isVertical, panelRef, writeDragSize]);

  React.useLayoutEffect(() => {
    if (disabled) return;
    const panel = panelRef.current;
    const card = cardRef.current;
    if (!panel || !card) return;

    if (lastClosedSizeKeyRef.current !== closedSize) {
      lastClosedSizeKeyRef.current = closedSize;
      closedPxRef.current = resolveClosedPx(closedSize);
    }
    const closedPx = closedPxRef.current;
    if (!isVertical) {
      panel.dataset.targetWidth = String(isOpen ? size : closedPx);
    }

    if (!springMountedRef.current) {
      springMountedRef.current = true;
      prevOpenRef.current = isOpen;
      prevSizeRef.current = size;
      closedSpringRef.current = new PanelSpring(isOpen ? 0 : 100);
      sizeSpringRef.current = new PanelSpring(size);
      paintSpring();
      return;
    }

    if (isResizing) return;

    const wasOpen = prevOpenRef.current;
    const prevSize = prevSizeRef.current;
    prevOpenRef.current = isOpen;
    prevSizeRef.current = size;

    const closedSpring = closedSpringRef.current ?? new PanelSpring(wasOpen ? 0 : 100);
    const sizeSpring = sizeSpringRef.current ?? new PanelSpring(prevSize);
    closedSpringRef.current = closedSpring;
    sizeSpringRef.current = sizeSpring;

    const openChanged = wasOpen !== isOpen;
    const sizeChanged = prevSize !== size;
    if (!openChanged && !sizeChanged) return;

    if (wasOpen && !isOpen && card.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const draggedSize = sizeFromDragRef.current;
    const reduced = prefersReducedMotion();
    const instant = coverChanged || draggedSize || layoutAnimationMs === 0 || reduced;

    if (instant) {
      stopFlight(true);
      closedSpring.snap(isOpen ? 0 : 100);
      sizeSpring.snap(size);
      paintSpring();
      if (reduced && isOpen && !wasOpen && !coverChanged && layoutAnimationMs > 0) {
        card.animate?.({ opacity: [0, 1] }, { duration: 150, easing: 'ease-out' });
      }
      return;
    }

    if (openChanged) {
      if (isOpen) {
        sizeSpring.snap(size);
        closedSpring.configure(panelSpringDuration(Math.abs(size - closedPx)), 0);
        closedSpring.set(0);
      } else {
        closedSpring.configure(panelSpringDuration(Math.abs(sizeSpring.value - closedPx)), 0);
        closedSpring.set(100);
      }
    } else if (isOpen && sizeChanged) {
      sizeSpring.configure(panelSpringDuration(Math.abs(size - sizeSpring.value)), 0);
      sizeSpring.set(size);
    } else {
      sizeSpring.snap(size);
      paintSpring();
      return;
    }

    releaseFlightHoldRef.current ??= holdLayoutTransition();
    paintSpring();

    const land = () => {
      stopFlightRef.current = null;
      cancelFlightTimerRef.current?.();
      cancelFlightTimerRef.current = null;
      closedSpring.snap(closedSpring.target);
      sizeSpring.snap(sizeSpring.target);
      paintSpring();
      releaseFlightHoldRef.current?.();
      releaseFlightHoldRef.current = null;
    };

    if (!stopFlightRef.current) {
      stopFlightRef.current = panelFrameLoop.add((dt) => {
        closedSpring.step(dt);
        sizeSpring.step(dt);
        paintSpring();
        if (!closedSpring.resting || !sizeSpring.resting) return true;
        land();
        return false;
      });
    }

    cancelFlightTimerRef.current?.();
    cancelFlightTimerRef.current = afterDelay(PANEL_FLIGHT_TIMEOUT_MS, () => {
      stopFlightRef.current?.();
      land();
    });
  }, [cardRef, closedSize, coverChanged, disabled, isOpen, isResizing, isVertical, layoutAnimationMs, paintSpring, panelRef, size, sizeFromDragRef, stopFlight]);

  React.useEffect(() => () => stopFlight(true), [stopFlight]);

  return { stopFlight, snapForDragStart, snapAfterDrag, writeDragSize };
};
