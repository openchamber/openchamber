import React from 'react';
import { flushSync } from 'react-dom';

export function useMarkdownTableMeasurement(
  tableRef: React.RefObject<HTMLTableElement | null>,
  wrapper: React.RefObject<HTMLDivElement | null>,
  settled: boolean,
  measureChat: boolean,
  read: (table: HTMLTableElement, container: HTMLElement, view: Window) => void,
): void {
  const readRef = React.useRef(read);
  const remeasureRef = React.useRef<(() => void) | null>(null);
  React.useLayoutEffect(() => {
    readRef.current = read;
    remeasureRef.current?.();
  }, [read]);
  React.useLayoutEffect(() => {
    const table = tableRef.current;
    const parent = wrapper.current?.parentElement;
    const container = parent?.hasAttribute('data-oc-island') ? parent.parentElement : parent;
    const view = table?.ownerDocument.defaultView;
    if (!table || !container || !view || !settled) return;
    const measure = () => readRef.current(table, container, view);
    if (!globalThis.ResizeObserver) {
      measure();
      remeasureRef.current = measure;
      return () => { remeasureRef.current = null; };
    }
    let delivered = false;
    const observer = new ResizeObserver(() => {
      delivered = true;
      flushSync(measure);
    });
    remeasureRef.current = () => {
      if (delivered) measure();
    };
    observer.observe(container);
    const chatViewport = measureChat ? wrapper.current?.closest<HTMLElement>('[data-scrollbar="chat"]') : null;
    if (chatViewport) observer.observe(chatViewport);
    return () => {
      remeasureRef.current = null;
      observer.disconnect();
    };
  }, [tableRef, wrapper, settled, measureChat]);
}
