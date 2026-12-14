import { useEffect } from "react";

type Entry = { key: string; top: number; height: number };
type Anchor = { key: string; offset: number; scrollTop: number };

export type ReadingAnchorScroller = {
  entries: () => readonly Entry[];
  entry: (key: string) => Entry | null;
  scrollTop: () => number;
  scrollTo: (top: number) => number;
  onScroll: (capture: () => void) => () => void;
  onContentLayout: (restore: () => void) => () => void;
};

function firstEntryBelow(entries: readonly Entry[], scrollTop: number): Anchor | null {
  let low = 0;
  let high = entries.length - 1;
  let found: Anchor | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const entry = entries[middle];
    if (entry.top + entry.height > scrollTop) {
      found = { key: entry.key, offset: entry.top - scrollTop, scrollTop };
      high = middle - 1;
    } else {
      low = middle + 1;
    }
  }
  return found;
}

export function useReadingAnchor(scroller: ReadingAnchorScroller | null): void {
  useEffect(() => {
    if (!scroller) return;
    let anchor: Anchor | null = null;
    const capture = (scrollTop = scroller.scrollTop()) => {
      anchor = scrollTop > 0 ? firstEntryBelow(scroller.entries(), scrollTop) : null;
    };
    const restore = () => {
      let top = scroller.scrollTop();
      if (anchor && anchor.scrollTop === top) {
        const entry = scroller.entry(anchor.key);
        if (entry) {
          const delta = entry.top - top - anchor.offset;
          if (Math.abs(delta) >= 1) top = scroller.scrollTo(top + delta);
        }
      }
      capture(top);
    };
    capture();
    const stopScroll = scroller.onScroll(() => capture());
    const stopLayout = scroller.onContentLayout(restore);
    return () => {
      stopScroll();
      stopLayout();
    };
  }, [scroller]);
}
