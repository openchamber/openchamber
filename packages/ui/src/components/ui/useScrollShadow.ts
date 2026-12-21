import React from "react";
import { cancelWhenLayoutSettled, isLayoutAnimating, runWhenLayoutSettled } from "@/lib/layoutAnimation";


export type ScrollShadowOrientation = "vertical" | "horizontal";
export type ScrollShadowVisibility = "both" | "none" | "top" | "bottom" | "left" | "right";

type UseScrollShadowOptions = {
  orientation?: ScrollShadowOrientation;
  offset?: number;
  isEnabled?: boolean;
  hideTopShadow?: boolean;
  hideBottomShadow?: boolean;
  observeMutations?: boolean;
  onVisibilityChange?: (state: ScrollShadowVisibility) => void;
};

const SCROLL_SHADOW_ATTRIBUTES = [
  "top",
  "bottom",
  "top-bottom",
  "left",
  "right",
  "left-right",
] as const;

const clearScrollShadowAttributes = (el: HTMLElement): void => {
  SCROLL_SHADOW_ATTRIBUTES.forEach((attr) => {
    el.removeAttribute(`data-${attr}-scroll`);
  });
};

const setScrollShadowAttributes = (
  el: HTMLElement,
  hasBefore: boolean,
  hasAfter: boolean,
  prefix: "top" | "left",
  suffix: "bottom" | "right",
): void => {
  const bothKey = `${prefix}${suffix.charAt(0).toUpperCase()}${suffix.slice(1)}Scroll` as const;

  if (hasBefore && hasAfter) {
    (el.dataset as Record<string, string>)[bothKey] = "true";
    el.removeAttribute(`data-${prefix}-scroll`);
    el.removeAttribute(`data-${suffix}-scroll`);
  } else {
    el.dataset[`${prefix}Scroll`] = String(hasBefore);
    el.dataset[`${suffix}Scroll`] = String(hasAfter);
    el.removeAttribute(`data-${prefix}-${suffix}-scroll`);
  }
};

export const useScrollShadow = (
  elementRef: React.RefObject<HTMLElement | null>,
  {
    orientation = "vertical",
    offset = 0,
    isEnabled = true,
    hideTopShadow = false,
    hideBottomShadow = false,
    observeMutations = true,
    onVisibilityChange,
  }: UseScrollShadowOptions = {},
): void => {
  const visibleRef = React.useRef<ScrollShadowVisibility>("none");
  const appliedRef = React.useRef<{ initialized: boolean; before: boolean; after: boolean; enabled: boolean }>({
    initialized: false,
    before: false,
    after: false,
    enabled: false,
  });

  const checkOverflow = React.useCallback(() => {
    const el = elementRef.current;
    if (!el) return;

    if (!isEnabled) {
      if (!appliedRef.current.initialized || appliedRef.current.enabled) {
        clearScrollShadowAttributes(el);
        appliedRef.current = { initialized: true, before: false, after: false, enabled: false };
      }
      return;
    }

    const SUBPIXEL_TOLERANCE = 1;
    const hasBefore =
      orientation === "vertical"
        ? el.scrollTop > offset + SUBPIXEL_TOLERANCE
        : Math.abs(el.scrollLeft) > offset + SUBPIXEL_TOLERANCE;
    let hasAfter =
      orientation === "vertical"
        ? el.scrollHeight - (el.scrollTop + el.clientHeight) > offset + SUBPIXEL_TOLERANCE
        : el.scrollWidth - (Math.abs(el.scrollLeft) + el.clientWidth) > offset + SUBPIXEL_TOLERANCE;

    const effectiveHasBefore = hideTopShadow && orientation === "vertical" ? false : hasBefore;

    if (hideBottomShadow && orientation === "vertical") {
      hasAfter = false;
    }

    if (
      !appliedRef.current.initialized
      || !appliedRef.current.enabled
      || appliedRef.current.before !== effectiveHasBefore
      || appliedRef.current.after !== hasAfter
    ) {
      setScrollShadowAttributes(
        el,
        effectiveHasBefore,
        hasAfter,
        orientation === "vertical" ? "top" : "left",
        orientation === "vertical" ? "bottom" : "right",
      );
      appliedRef.current = { initialized: true, before: effectiveHasBefore, after: hasAfter, enabled: true };
    }

    const next: ScrollShadowVisibility = effectiveHasBefore && hasAfter
      ? "both"
      : effectiveHasBefore
        ? (orientation === "vertical" ? "top" : "left")
        : hasAfter
          ? (orientation === "vertical" ? "bottom" : "right")
          : "none";
    if (next !== visibleRef.current) {
      visibleRef.current = next;
      onVisibilityChange?.(next);
    }
  }, [elementRef, hideTopShadow, hideBottomShadow, isEnabled, offset, onVisibilityChange, orientation]);

  React.useEffect(() => {
    const el = elementRef.current;
    if (!el) return;

    let rafId: number | null = null;
    const throttledCheck = () => {
      if (rafId !== null) return;
      if (isLayoutAnimating()) {
        runWhenLayoutSettled(throttledCheck);
        return;
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        checkOverflow();
      });
    };

    const handleScroll = () => checkOverflow();
    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(throttledCheck) : null;
    const mutationObserver =
      observeMutations && typeof MutationObserver !== "undefined" ? new MutationObserver(throttledCheck) : null;

    if (isLayoutAnimating()) {
      runWhenLayoutSettled(throttledCheck);
    } else {
      checkOverflow();
    }

    el.addEventListener("scroll", handleScroll, { passive: true });
    resizeObserver?.observe(el);
    mutationObserver?.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      cancelWhenLayoutSettled(throttledCheck);
      el.removeEventListener("scroll", handleScroll);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      clearScrollShadowAttributes(el);
    };
  }, [checkOverflow, elementRef, observeMutations]);
};
