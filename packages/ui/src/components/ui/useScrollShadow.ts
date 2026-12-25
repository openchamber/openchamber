import React from "react";
import { cancelWhenLayoutSettled, isLayoutAnimating, runWhenLayoutSettled } from "@/lib/layoutAnimation";


export type ScrollShadowOrientation = "vertical" | "horizontal";

type UseScrollShadowOptions = {
  orientation?: ScrollShadowOrientation;
  hideTopShadow?: boolean;
  hideBottomShadow?: boolean;
  observeMutations?: boolean;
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
    hideTopShadow = false,
    hideBottomShadow = false,
    observeMutations = true,
  }: UseScrollShadowOptions = {},
): void => {
  const appliedRef = React.useRef<{ initialized: boolean; before: boolean; after: boolean }>({
    initialized: false,
    before: false,
    after: false,
  });

  const checkOverflow = React.useCallback(() => {
    const el = elementRef.current;
    if (!el) return;

    const SUBPIXEL_TOLERANCE = 1;
    const hasBefore =
      orientation === "vertical"
        ? el.scrollTop > SUBPIXEL_TOLERANCE
        : Math.abs(el.scrollLeft) > SUBPIXEL_TOLERANCE;
    let hasAfter =
      orientation === "vertical"
        ? el.scrollHeight - (el.scrollTop + el.clientHeight) > SUBPIXEL_TOLERANCE
        : el.scrollWidth - (Math.abs(el.scrollLeft) + el.clientWidth) > SUBPIXEL_TOLERANCE;

    const effectiveHasBefore = hideTopShadow && orientation === "vertical" ? false : hasBefore;

    if (hideBottomShadow && orientation === "vertical") {
      hasAfter = false;
    }

    if (
      !appliedRef.current.initialized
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
      appliedRef.current = { initialized: true, before: effectiveHasBefore, after: hasAfter };
    }
  }, [elementRef, hideTopShadow, hideBottomShadow, orientation]);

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
      appliedRef.current = { initialized: false, before: false, after: false };
    };
  }, [checkOverflow, elementRef, observeMutations]);
};
