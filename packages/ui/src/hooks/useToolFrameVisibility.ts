import React from 'react';

const isScrollableOverflow = (value: string): boolean => (
  value === 'auto' || value === 'scroll' || value === 'overlay'
);

export const resolveScrollRoot = (element: HTMLElement): HTMLElement | null => {
  let current = element.parentElement;
  while (current) {
    if (isScrollableOverflow(window.getComputedStyle(current).overflowY)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
};

export const useToolFrameVisibility = (
  boxRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  mountMargin: string,
  keepMargin: string,
): boolean => {
  const [onScreen, setOnScreen] = React.useState(false);
  React.useEffect(() => {
    if (!enabled) return undefined;
    const box = boxRef.current;
    if (!box) return undefined;
    const Observer = globalThis.IntersectionObserver;
    if (!Observer) {
      setOnScreen(true);
      return undefined;
    }
    const root = resolveScrollRoot(box);
    const rootMargin = onScreen ? keepMargin : mountMargin;
    const observer = new Observer(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        setOnScreen((current) => (current === latest.isIntersecting ? current : latest.isIntersecting));
      },
      { root, rootMargin },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [boxRef, enabled, keepMargin, mountMargin, onScreen]);
  return onScreen;
};
