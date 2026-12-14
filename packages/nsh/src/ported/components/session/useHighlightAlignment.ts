import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import type { ViewRef } from "nsh";

export function useHighlightAlignment<TRow extends { value: string }>(
  index: number,
  rows: readonly TRow[],
  rowRefs: RefObject<Map<string, ViewRef>>,
): void {
  const alignedIndex = useRef(index);

  useLayoutEffect(() => {
    if (alignedIndex.current === index) return;
    alignedIndex.current = index;
    const row = rows[index];
    if (row) rowRefs.current.get(row.value)?.reveal({ vertical: "nearest", animated: false });
  }, [index, rows, rowRefs]);
}
