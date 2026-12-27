import React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';

const HOLD_LIMIT_MS = 1000;

type Held = { element: HTMLElement | null; last: number | null; holding: boolean; observer: ResizeObserver | null };

export const useHeldHeightRef = (
  hold: boolean,
  scheduleRelease: (ms: number, release: () => void) => () => void = afterDelay,
): ((element: HTMLElement | null) => void) => {
  const [held] = React.useState<Held>(() => ({ element: null, last: null, holding: false, observer: null }));
  const attach = React.useCallback((element: HTMLElement | null) => {
    if (held.element === element) return;
    held.observer?.disconnect();
    held.element = element;
    held.last = null;
    held.observer = element && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
        if (!held.holding) held.last = element.offsetHeight || null;
      })
      : null;
    if (element) held.observer?.observe(element);
  }, [held]);
  React.useEffect(() => () => attach(null), [attach]);
  React.useLayoutEffect(() => {
    const element = held.element;
    if (!hold || !element) return;
    held.last ??= element.offsetHeight || null;
    if (held.last === null) return;
    held.holding = true;
    element.style.height = `${held.last}px`;
    element.style.overflow = 'clip';
    const release = () => {
      if (!held.holding) return;
      held.holding = false;
      element.style.height = '';
      element.style.overflow = '';
      held.last = element.offsetHeight || null;
    };
    const cancel = scheduleRelease(HOLD_LIMIT_MS, release);
    return () => {
      cancel();
      release();
    };
  }, [held, hold, scheduleRelease]);
  return attach;
};
