import React from 'react';
import { flushSync } from 'react-dom';
import { onNextFrame } from '@/lib/timing/onNextFrame';

export function useMarkdownTableMeasurement(
  tableRef: React.RefObject<HTMLTableElement | null>,
  wrapper: React.RefObject<HTMLDivElement | null>,
  settled: boolean,
  measureChat: boolean,
  read: (table: HTMLTableElement, container: HTMLElement, view: Window) => void,
): void {
  const measuredRef = React.useRef<HTMLTableElement | null>(null);
  React.useLayoutEffect(() => {
    const table = tableRef.current;
    const parent = wrapper.current?.parentElement;
    const container = parent?.hasAttribute('data-oc-island') ? parent.parentElement : parent;
    const view = table?.ownerDocument.defaultView;
    if (!table || !container || !view || !settled) return;
    const measure = () => {
      measuredRef.current = table;
      read(table, container, view);
    };
    let cancelFirst: (() => void) | null = null;
    if (measuredRef.current === table) measure();
    else cancelFirst = onNextFrame(() => flushSync(measure));
    const observer = new ResizeObserver(() => {
      if (measuredRef.current === table) {
        measure();
        return;
      }
      cancelFirst?.();
      cancelFirst = null;
      flushSync(measure);
    });
    observer.observe(container);
    const chatViewport = measureChat ? wrapper.current?.closest<HTMLElement>('[data-scrollbar="chat"]') : null;
    if (chatViewport) observer.observe(chatViewport);
    return () => {
      cancelFirst?.();
      observer.disconnect();
    };
  }, [tableRef, wrapper, settled, measureChat, read]);
}
