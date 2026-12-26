import React from 'react';
import { holdLayoutTransition, prefersReducedMotion, runWhenLayoutSettled } from '@/lib/layoutAnimation';
import { PANEL_FLIGHT_TIMEOUT_MS, panelFrameLoop, panelOpacity, PanelSpring, panelSpringDuration } from '@/lib/motion/panelSpring';
import { afterDelay } from '@/lib/timing/afterDelay';

interface UseSidebarSpringParams {
  sidebarRef: React.RefObject<HTMLDivElement | null>;
  asideRef: React.RefObject<HTMLElement | null>;
  isOpen: boolean;
  isMobile: boolean;
  isResizing: boolean;
  peeking: boolean;
  openWidth: number;
  closedWidth?: number;
  layoutAnimationMs: number;
  onSettledClosed: () => void;
}

interface SidebarSpringHandle {
  snapForDragStart: (width: number) => void;
}

export const useSidebarSpring = ({
  sidebarRef,
  asideRef,
  isOpen,
  isMobile,
  isResizing,
  peeking,
  openWidth,
  closedWidth = 0,
  layoutAnimationMs,
  onSettledClosed,
}: UseSidebarSpringParams): SidebarSpringHandle => {
  const closedSpringRef = React.useRef<PanelSpring | null>(null);
  const stopFlightRef = React.useRef<(() => void) | null>(null);
  const cancelFlightTimerRef = React.useRef<(() => void) | null>(null);
  const releaseFlightHoldRef = React.useRef<(() => void) | null>(null);
  const mountedRef = React.useRef(false);
  const prevOpenRef = React.useRef(isOpen);
  const openWidthRef = React.useRef(openWidth);
  openWidthRef.current = openWidth;
  const closedWidthRef = React.useRef(closedWidth);
  closedWidthRef.current = closedWidth;
  const peekingRef = React.useRef(peeking);
  peekingRef.current = peeking;
  const isOpenRef = React.useRef(isOpen);
  isOpenRef.current = isOpen;
  const lastOpacityRef = React.useRef<string | null>(null);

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

  const paintSpring = React.useCallback(() => {
    const sidebar = sidebarRef.current;
    const closedSpring = closedSpringRef.current;
    if (!sidebar || !closedSpring) return;

    const closed = Math.min(1, Math.max(0, closedSpring.value / 100));
    const rail = closedWidthRef.current;
    const px = rail + (openWidthRef.current - rail) * (1 - closed);
    const widthCss = `${px === 0 || px === openWidthRef.current ? Math.round(px) : px.toFixed(2)}px`;
    sidebar.style.width = widthCss;
    sidebar.style.minWidth = widthCss;
    sidebar.style.maxWidth = widthCss;

    const aside = asideRef.current;
    if (aside) {
      const nextOpacity = peekingRef.current || rail ? '' : panelOpacity(closed);
      if (lastOpacityRef.current !== nextOpacity) {
        lastOpacityRef.current = nextOpacity;
        aside.style.opacity = nextOpacity;
      }
    }
  }, [asideRef, sidebarRef]);

  const snapForDragStart = React.useCallback((width: number) => {
    stopFlight(true);
    openWidthRef.current = width;
    closedSpringRef.current?.snap(0);
    paintSpring();
  }, [paintSpring, stopFlight]);

  React.useLayoutEffect(() => {
    if (isMobile) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;

    sidebar.dataset.targetWidth = String(isOpen ? openWidth : closedWidth);

    if (!mountedRef.current) {
      mountedRef.current = true;
      prevOpenRef.current = isOpen;
      closedSpringRef.current = new PanelSpring(isOpen ? 0 : 100);
      paintSpring();
      return;
    }

    if (isResizing) return;

    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;

    const closedSpring = closedSpringRef.current ?? new PanelSpring(wasOpen ? 0 : 100);
    closedSpringRef.current = closedSpring;

    if (wasOpen === isOpen) {
      if (!stopFlightRef.current) paintSpring();
      return;
    }

    const aside = asideRef.current;
    if (wasOpen && !isOpen && aside?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const reduced = prefersReducedMotion();
    const instant = layoutAnimationMs === 0 || reduced;

    if (instant) {
      stopFlight(true);
      closedSpring.snap(isOpen ? 0 : 100);
      paintSpring();
      if (!isOpen) onSettledClosed();
      if (reduced && isOpen && !wasOpen && layoutAnimationMs > 0) {
        aside?.animate?.({ opacity: [0, 1] }, { duration: 150, easing: 'ease-out' });
      }
      return;
    }

    closedSpring.configure(panelSpringDuration(openWidth), 0);
    closedSpring.set(isOpen ? 0 : 100);
    releaseFlightHoldRef.current ??= holdLayoutTransition();
    paintSpring();

    if (!isOpen) {
      runWhenLayoutSettled(() => {
        if (!isOpenRef.current) onSettledClosed();
      });
    }

    const land = () => {
      stopFlightRef.current = null;
      cancelFlightTimerRef.current?.();
      cancelFlightTimerRef.current = null;
      closedSpring.snap(closedSpring.target);
      paintSpring();
      releaseFlightHoldRef.current?.();
      releaseFlightHoldRef.current = null;
    };

    if (!stopFlightRef.current) {
      stopFlightRef.current = panelFrameLoop.add((dt) => {
        closedSpring.step(dt);
        paintSpring();
        if (!closedSpring.resting) return true;
        land();
        return false;
      });
    }

    cancelFlightTimerRef.current?.();
    cancelFlightTimerRef.current = afterDelay(PANEL_FLIGHT_TIMEOUT_MS, () => {
      stopFlightRef.current?.();
      land();
    });
  }, [asideRef, closedWidth, isMobile, isOpen, isResizing, layoutAnimationMs, onSettledClosed, openWidth, paintSpring, peeking, sidebarRef, stopFlight]);

  React.useEffect(() => () => stopFlight(true), [stopFlight]);

  return { snapForDragStart };
};
