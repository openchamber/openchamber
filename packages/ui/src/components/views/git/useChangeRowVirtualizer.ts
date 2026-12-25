import React from 'react';
import { defaultRangeExtractor, observeElementRect, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { shownRowsOf } from '@/lib/measure-shown-row';

const VIRTUALIZE_FROM_ROWS = 100;
const PHONE_VIRTUALIZE_FROM_ROWS = 1000;
export const CHANGE_ROW_ESTIMATE_PX = 34;

const shownRows = shownRowsOf(CHANGE_ROW_ESTIMATE_PX);
const seenRowHeights = new Map<string, number>();

export const useChangeRowVirtualizer = <Row extends { key: string }>({ rows, kindOf, wide, isMobile, scrollRef, savedOffset }: {
  rows: ReadonlyArray<Row>;
  kindOf: (row: Row) => string;
  wide: boolean;
  isMobile: boolean;
  scrollRef: React.RefObject<HTMLElement | null>;
  savedOffset: () => number;
}) => {
  const shouldVirtualize = rows.length >= (isMobile ? PHONE_VIRTUALIZE_FROM_ROWS : VIRTUALIZE_FROM_ROWS);
  const heightKeyOf = (index: number): string => (rows[index] ? kindOf(rows[index]) : '');
  const [focusedRowKey, setFocusedRowKey] = React.useState<string | null>(null);
  const focusedRowIndex = React.useMemo(
    () => (shouldVirtualize && focusedRowKey !== null ? rows.findIndex((row) => row.key === focusedRowKey) : -1),
    [focusedRowKey, rows, shouldVirtualize],
  );
  const extractRange = React.useCallback((range: Range) => {
    const indexes = defaultRangeExtractor(range);
    if (focusedRowIndex < 0) return indexes;
    const kept = [focusedRowIndex - 1, focusedRowIndex, focusedRowIndex + 1].filter((index) => index >= 0 && index < range.count);
    return [...new Set([...indexes, ...kept])].sort((a, b) => a - b);
  }, [focusedRowIndex]);
  const rowVirtualizer = useVirtualizer<HTMLElement, HTMLElement>({
    count: rows.length,
    enabled: shouldVirtualize,
    getScrollElement: () => scrollRef.current,
    initialOffset: () => scrollRef.current?.scrollTop ?? savedOffset(),
    initialRect: { width: 0, height: globalThis.innerHeight || 1200 },
    observeElementRect: (list, report) => observeElementRect(list, (rect) => {
      if (rect.height > 0) report(rect);
    }),
    estimateSize: (index) => seenRowHeights.get(heightKeyOf(index)) ?? CHANGE_ROW_ESTIMATE_PX,
    measureElement: (row, entry, list) => {
      const index = list.indexFromElement(row);
      const known = entry ? undefined : list.itemSizeCache.get(list.options.getItemKey(index));
      if (known) return known;
      const height = shownRows.measureElement(row, entry, list);
      if (row.isConnected && row.getClientRects().length > 0) seenRowHeights.set(heightKeyOf(index), height);
      return height;
    },
    rangeExtractor: extractRange,
    overscan: 12,
    getItemKey: (index) => rows[index]?.key ?? index,
  });
  const focusedRowHandlers = {
    onFocus: (event: React.FocusEvent) => {
      const index = event.target.closest('[data-index]')?.getAttribute('data-index');
      setFocusedRowKey(index == null ? null : rows[Number(index)]?.key ?? null);
    },
    onBlur: (event: React.FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusedRowKey(null);
    },
  };
  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const { measureElement } = rowVirtualizer;
  const [widestRow, setWidestRow] = React.useState(0);
  const measureRow = React.useCallback((node: HTMLElement | null) => {
    measureElement(node);
    if (!node || !wide) return;
    const width = node.scrollWidth;
    setWidestRow((previous) => (width > previous ? width : previous));
  }, [measureElement, wide]);
  const scrollOffset = rowVirtualizer.scrollOffset ?? 0;
  const firstVisibleIndex = shouldVirtualize ? virtualRows.find((item) => item.end > scrollOffset)?.index ?? 0 : 0;
  return { virtualRows, totalSize, widestRow, firstVisibleIndex, measureRow, shouldVirtualize, focusedRowHandlers };
};
