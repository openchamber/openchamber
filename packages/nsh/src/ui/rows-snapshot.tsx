import { untracked } from "nsh";

import type { RenderRow } from "@/components/chat/timeline/types";

type RowsSnapshotProps = {
  rows: readonly RenderRow[];
  onBeforeChange: (previous: readonly RenderRow[], next: readonly RenderRow[]) => void;
};

export function RowsSnapshot(props: RowsSnapshotProps) {
  let previous = props.rows;
  return () => {
    const next = props.rows;
    if (next !== previous) {
      const before = previous;
      previous = next;
      untracked(() => props.onBeforeChange(before, next));
    }
    return null;
  };
}
