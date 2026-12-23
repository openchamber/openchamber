import React from 'react';

import { onNextFrame } from '@/lib/timing/onNextFrame';

export const useSafeAreaCollisionPadding = (active: boolean, margin: number) => {
  const [padding, setPadding] = React.useState({ top: margin, right: margin, bottom: margin, left: margin });

  React.useLayoutEffect(() => {
    if (!active) return;
    let cancelFrame: (() => void) | undefined;
    const measure = () => {
      const styles = getComputedStyle(document.documentElement);
      const inset = (side: string) => Math.max(0, Number.parseFloat(styles.getPropertyValue(`--oc-safe-area-${side}`)) || 0) + margin;
      const next = { top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') };
      setPadding((previous) => previous.top === next.top && previous.right === next.right
        && previous.bottom === next.bottom && previous.left === next.left ? previous : next);
    };
    const scheduleMeasure = () => {
      cancelFrame?.();
      cancelFrame = onNextFrame(measure);
    };
    measure();
    const observer = new MutationObserver(scheduleMeasure);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    window.addEventListener('resize', scheduleMeasure);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', scheduleMeasure);
    return () => {
      cancelFrame?.();
      observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      viewport?.removeEventListener('resize', scheduleMeasure);
    };
  }, [active, margin]);

  return padding;
};
