import React from 'react';

const ENTRY_SELECTOR = '[data-diff-entry]';

type Anchor = { node: HTMLElement; offset: number; scrollTop: number };

const firstEntryBelow = (entriesInDocumentOrder: NodeListOf<HTMLElement>, viewportTop: number, scrollTop: number): Anchor | null => {
  let low = 0;
  let high = entriesInDocumentOrder.length - 1;
  let found: Anchor | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const rect = entriesInDocumentOrder[middle].getBoundingClientRect();
    if (rect.bottom > viewportTop) {
      found = { node: entriesInDocumentOrder[middle], offset: rect.top - viewportTop, scrollTop };
      high = middle - 1;
    } else {
      low = middle + 1;
    }
  }
  return found;
};

export function useReadingAnchor(scroller: HTMLElement | null): void {
  React.useEffect(() => {
    const content = scroller?.querySelector<HTMLElement>('[data-diff-virtual-content]');
    if (!scroller || !content) return;
    let anchor: Anchor | null = null;
    let checkedInitial = false;
    const capture = () => {
      anchor = scroller.scrollTop > 0
        ? firstEntryBelow(content.querySelectorAll<HTMLElement>(ENTRY_SELECTOR), scroller.getBoundingClientRect().top, scroller.scrollTop)
        : null;
    };
    const restore = () => {
      if (!anchor) {
        if (!checkedInitial) {
          checkedInitial = true;
          capture();
        }
        return;
      }
      const movedByOthers = anchor.scrollTop !== scroller.scrollTop;
      if (anchor.node.isConnected && !movedByOthers) {
        const delta = anchor.node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.offset;
        if (Math.abs(delta) >= 1) scroller.scrollTop += delta;
      }
      capture();
    };
    const resizes = new ResizeObserver(restore);
    resizes.observe(content);
    const moves = new MutationObserver(() => {
      if (anchor) restore();
    });
    moves.observe(content, { childList: true, subtree: true });
    scroller.addEventListener('scroll', capture, { passive: true });
    return () => {
      resizes.disconnect();
      moves.disconnect();
      scroller.removeEventListener('scroll', capture);
    };
  }, [scroller]);
}
