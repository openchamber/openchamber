import React from 'react';

export function useWidthAtLeast<T extends HTMLElement>(enterPx: number, leavePx: number): [React.RefCallback<T>, boolean] {
  const [wide, setWide] = React.useState(false);
  const ref = React.useCallback((element: T | null) => {
    if (!element) return;
    const measure = () => {
      const { width } = element.getBoundingClientRect();
      setWide((previous) => (previous ? width >= leavePx : width >= enterPx));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [enterPx, leavePx]);
  return [ref, wide];
}
