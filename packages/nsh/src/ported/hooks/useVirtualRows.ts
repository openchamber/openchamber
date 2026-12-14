import type { ListProps, ListRef } from "nsh";
import { useRef } from "react";

type VirtualRowsOptions = {
  count: number;
  rowHeight: number;
  itemKey?: (index: number) => string | number;
  initialOffset?: number;
};

const fullRows = { itemVisibleThreshold: 1 };

export function useVirtualRows<Item>({ count, rowHeight, itemKey, initialOffset }: VirtualRowsOptions) {
  const listRef = useRef<ListRef | null>(null);
  const visible = useRef<readonly { index: number; key: string }[]>([]);
  const initialIndex = useRef(initialOffset === undefined || rowHeight <= 0
    ? undefined
    : Math.max(0, Math.min(count - 1, Math.floor(initialOffset / rowHeight))));

  const keyAt = (index: number) => String(itemKey?.(index) ?? index);
  const listProps = {
    ref: (node: ListRef) => { listRef.current = node; },
    estimatedItemSize: rowHeight,
    initialScrollIndex: initialIndex.current,
    keyExtractor: (_item: Item, index: number) => keyAt(index),
    viewabilityConfig: fullRows,
    onViewableItemsChange: ({ viewableItems }) => { visible.current = viewableItems; },
  } satisfies Pick<ListProps<Item>, "ref" | "estimatedItemSize" | "initialScrollIndex" | "keyExtractor" | "viewabilityConfig" | "onViewableItemsChange">;

  const scrollToIndex = (index: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= count) return;
    const rows = visible.current.filter((row) => row.index < count && row.key === keyAt(row.index));
    if (rows.some((row) => row.index === index)) return;
    const last = rows.reduce((end, row) => Math.max(end, row.index), -1);
    listRef.current?.scrollToIndex({ index, viewPosition: last >= 0 && last < index ? 1 : 0, animated: false });
  };

  return { listRef, listProps, scrollToIndex };
}
