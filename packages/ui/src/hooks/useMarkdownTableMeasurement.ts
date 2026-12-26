import React from 'react';
import { flushSync } from 'react-dom';
import { hasFinalWidth } from '@/hooks/usePinWidthThroughLayoutAnimation';
import { cancelWhenLayoutSettled, isLayoutAnimating, runWhenLayoutSettled } from '@/lib/layoutAnimation';

export function useMarkdownTableMeasurement(
  tableRef: React.RefObject<HTMLTableElement | null>,
  wrapper: React.RefObject<HTMLDivElement | null>,
  settled: boolean,
  measureChat: boolean,
  measured: boolean,
  read: (table: HTMLTableElement, container: HTMLElement, view: Window) => void,
): void {
  React.useLayoutEffect(() => {
    const table = tableRef.current;
    const parent = wrapper.current?.parentElement;
    const container = parent?.hasAttribute('data-oc-island') ? parent.parentElement : parent;
    const view = table?.ownerDocument.defaultView;
    if (!table || !container || !view || !settled) return;
    const runRead = () => read(table, container, view);
    const measure = () => {
      if (!isLayoutAnimating()) runRead();
      else if (hasFinalWidth(container)) flushSync(runRead);
      else runWhenLayoutSettled(runRead);
    };
    if (!measured) runRead();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const chatViewport = measureChat ? wrapper.current?.closest<HTMLElement>('[data-scrollbar="chat"]') : null;
    if (chatViewport) observer.observe(chatViewport);
    return () => {
      cancelWhenLayoutSettled(runRead);
      observer.disconnect();
    };
  }, [tableRef, wrapper, settled, measureChat, measured, read]);
}
