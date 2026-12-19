import * as React from 'react';

/**
 * Keeps one row of a scroller in view whenever `position` changes. Unlike
 * `scrollIntoView`, it moves only this scroller, never the clipped layout around it.
 */
export const useRevealInScroller = (position: string) => {
  const scrollerRef = React.useRef<HTMLElement | null>(null);
  const rowRef = React.useRef<HTMLButtonElement | null>(null);

  React.useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const row = rowRef.current?.getBoundingClientRect();
    if (!scroller || !row) return;
    const view = scroller.getBoundingClientRect();
    if (row.top < view.top) scroller.scrollTop += row.top - view.top;
    else if (row.bottom > view.bottom) scroller.scrollTop += row.bottom - view.bottom;
  }, [position]);

  return { scrollerRef, rowRef };
};
