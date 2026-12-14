import type { ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { useCallback, useEffect, useRef, useState } from "../../state/hooks/react";

export type ToolPreviewLifecycle = {
  onOpenChangeComplete?: (open: boolean) => void;
  returnFocus?: ViewRef;
};

const PREVIEW_ANIMATION_MS = 150;

export function useToolDialogEntry(open: boolean, animateEntry: boolean): boolean {
  const [ready, setReady] = useState(!animateEntry);
  useEffect(() => {
    if (!ready && open) setReady(true);
  }, [open, ready]);
  const setImagePreviewOpen = useUIStore((state) => state.setImagePreviewOpen);
  useEffect(() => {
    if (!open) return;
    setImagePreviewOpen(true);
    return () => setImagePreviewOpen(false);
  }, [open, setImagePreviewOpen]);
  return open && ready;
}

export function useToolPreviewOverlayState(open: boolean, { onOpenChangeComplete, returnFocus }: ToolPreviewLifecycle) {
  const rootRef = useRef<ViewRef | null>(null);
  const focusInside = useRef(false);
  const onFocusIn = useCallback(() => { focusInside.current = true; }, []);
  const onFocusOut = useCallback(() => { focusInside.current = false; }, []);
  const [isRendered, setIsRendered] = useState(open);
  const [isVisible, setIsVisible] = useState(open);
  const [isTransitioning, setIsTransitioning] = useState(false);

  useEffect(() => {
    setIsTransitioning(true);
    if (open) {
      setIsRendered(true);
      const frame = requestAnimationFrame(() => setIsVisible(true));
      const timer = setTimeout(() => setIsTransitioning(false), PREVIEW_ANIMATION_MS);
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
      };
    }

    setIsVisible(false);
    const root = rootRef.current;
    const restoreFocus = focusInside.current;
    const timer = setTimeout(() => {
      if (restoreFocus && focusInside.current && root && rootRef.current === root) returnFocus?.focus();
      setIsRendered(false);
      setIsTransitioning(false);
      onOpenChangeComplete?.(false);
    }, PREVIEW_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [onOpenChangeComplete, open, returnFocus]);

  return { isRendered, isVisible, isTransitioning, rootRef, onFocusIn, onFocusOut };
}
