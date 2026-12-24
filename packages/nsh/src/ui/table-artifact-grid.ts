import type { DataTableColumn } from "nsh/base";

export const TAIL_COLUMN: DataTableColumn = {
  key: "__tail", title: "", width: 0, grow: 1, resizable: false, sortable: false, movable: false, selectable: false,
  headerClass: "border-e-0", cellClass: "border-e-0 px-0",
};

export const ACTIVE_CELL = "shadow-[inset_0_0_0_1px] shadow-primary-base";
const PLAIN_ROW = "bg-surface-background";
const STRIPED_ROW = "bg-surface-subtle/40";

const GRID_CLASSES = {
  header: "bg-surface-subtle",
  headerCell: "border-b border-e border-edge-muted p-0 text-start font-mono font-medium leading-[18px] text-foreground",
  cell: "border-b border-e border-edge-muted px-2 py-1 font-mono leading-[18px] text-foreground",
  row: PLAIN_ROW,
  rowOdd: STRIPED_ROW,
  selectionFill: "bg-interactive-selection/45",
  cellSelected: ACTIVE_CELL,
};

const PINNED_HEADING_CLASSES = { ...GRID_CLASSES, row: STRIPED_ROW, rowOdd: PLAIN_ROW };

export const gridClasses = (pinnedRows: number) => (pinnedRows % 2 === 0 ? GRID_CLASSES : PINNED_HEADING_CLASSES);

export const pinnedRowClasses = (pinnedRows: number): string[] => Array.from({ length: pinnedRows }, () => PLAIN_ROW);

export const MIN_COLUMN_CHARS = 4;
const MAX_COLUMN_CHARS = 64;

export const measureColumnChars = (header: string[], rows: string[][], columnCount: number): number[] => {
  const widths = Array.from({ length: columnCount }, (_, column) => (header[column] ?? "").length);
  for (const row of rows) {
    for (let column = 0; column < row.length; column += 1) {
      const length = row[column]?.length ?? 0;
      if (length > (widths[column] ?? 0)) widths[column] = length;
    }
  }
  return widths.map((width) => Math.min(MAX_COLUMN_CHARS, Math.max(MIN_COLUMN_CHARS, width)));
};
