import * as React from 'react';

export const useRevealInScroller = (position: string) => {
  const scrollerRef = React.useRef<HTMLElement | null>(null);
  const rowRef = React.useRef<HTMLButtonElement | null>(null);

  const reveal = React.useCallback(() => {
    const scroller = scrollerRef.current;
    const row = rowRef.current?.getBoundingClientRect();
    if (!scroller || !row) return;
    const view = scroller.getBoundingClientRect();
    if (row.top < view.top) scroller.scrollTop += row.top - view.top;
    else if (row.bottom > view.bottom) scroller.scrollTop += row.bottom - view.bottom;
  }, []);

  React.useLayoutEffect(reveal, [position, reveal]);

  React.useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    let shown = scroller.clientHeight > 0;
    const observer = new ResizeObserver(() => {
      const wasShown = shown;
      shown = scroller.clientHeight > 0;
      if (shown && !wasShown) reveal();
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [reveal]);

  return { scrollerRef, rowRef };
};
