import React from 'react';
import { flushSync } from 'react-dom';

export function useMarkdownTableMeasurement(
  tableRef: React.RefObject<HTMLTableElement | null>,
  wrapper: React.RefObject<HTMLDivElement | null>,
  settled: boolean,
  measureChat: boolean,
  read: (table: HTMLTableElement, container: HTMLElement, view: Window) => void,
): void {
  React.useLayoutEffect(() => {
    const table = tableRef.current;
    const parent = wrapper.current?.parentElement;
    const container = parent?.hasAttribute('data-oc-island') ? parent.parentElement : parent;
    const view = table?.ownerDocument.defaultView;
    if (!table || !container || !view || !settled) return;
    const measure = () => read(table, container, view);
    if (!globalThis.ResizeObserver) {
      measure();
      return;
    }
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(container);
    const chatViewport = measureChat ? wrapper.current?.closest<HTMLElement>('[data-scrollbar="chat"]') : null;
    if (chatViewport) observer.observe(chatViewport);
    return () => observer.disconnect();
  }, [tableRef, wrapper, settled, measureChat, read]);
}
