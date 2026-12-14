import { useCallback, useLayoutEffect, useRef, useState } from "react";

const SCROLL_SETTLE_MS = 150;

export function createTooltipScrollScope(now = () => performance.now()) {
  let lastScroll = -Infinity;
  const openTooltips = new Set<() => void>();
  return {
    onScroll() {
      lastScroll = now();
      const dismissals = [...openTooltips];
      openTooltips.clear();
      for (const dismiss of dismissals) dismiss();
    },
    isSettling: () => now() - lastScroll < SCROLL_SETTLE_MS,
    watch(dismiss: () => void) {
      openTooltips.add(dismiss);
      return () => { openTooltips.delete(dismiss); };
    },
  };
}

type TooltipScrollScope = ReturnType<typeof createTooltipScrollScope>;
type TooltipActions = { close: () => void };

export function useScrollDismissedTooltip(scope?: TooltipScrollScope) {
  const [open, setOpen] = useState(false);
  const actionsRef = useRef<TooltipActions | null>(null);
  const stopWatching = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    stopWatching.current?.();
    stopWatching.current = null;
  }, []);
  const close = useCallback(() => {
    stop();
    setOpen(false);
  }, [stop]);

  useLayoutEffect(() => {
    actionsRef.current = { close };
    setOpen(false);
    return () => {
      stop();
      actionsRef.current = null;
    };
  }, [close, scope, stop]);

  const onOpenChange = useCallback((next: boolean, details?: { cancel: () => void }) => {
    if (!next) {
      close();
      return;
    }
    if (scope?.isSettling()) {
      details?.cancel();
      return;
    }
    stop();
    stopWatching.current = scope?.watch(close) ?? null;
    setOpen(true);
  }, [close, scope, stop]);

  return { actionsRef, onOpenChange, open };
}
