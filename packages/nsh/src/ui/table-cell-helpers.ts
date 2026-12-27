import "../host/collator";


import { cellParts, fromTsv, selectionSummary, sortedRowOrder, toTsv } from "@/components/views/files/previews/tableCells";
import type { SortDirection } from "@/components/views/files/previews/tableCells";
import { chartProgram } from "@/components/views/files/previews/tableChart";
import { loadColumnWidths, saveColumnWidths } from "@/lib/columnWidthMemory";
import type { ColumnWidths } from "@/lib/columnWidthMemory";
import { isExternalHttpUrl } from "@/lib/url";

import { openUrl } from "../host/open-url";

export type TableCellHelpers = {
  sortedRowOrder: (rows: string[][], column: number, direction: SortDirection, pinnedRows: number) => number[];
  cellParts: (text: string, href?: string) => ReturnType<typeof cellParts>;
  selectionSummary: (values: string[]) => { count: number; sum: string; average: string } | null;
  fromTsv: (text: string) => string[][];
  toTsv: (rows: string[][]) => string;
  chartProgram: (rows: string[][], headings: string[]) => string | null;
  columnValues: (values: string[]) => string[];
};

export type TableWidthMemory = {
  load: (table: string) => ColumnWidths;
  save: (table: string, widths: ColumnWidths) => void;
};

export const appTableCells: TableCellHelpers = {
  sortedRowOrder,
  cellParts,
  selectionSummary,
  fromTsv,
  toTsv,
  chartProgram,
  columnValues: (values) => [...values].sort(new Intl.Collator(undefined, { numeric: true }).compare),
};

export const appWidthMemory: TableWidthMemory = { load: loadColumnWidths, save: saveColumnWidths };

export const openTableLink = (url: string): void => {
  if (isExternalHttpUrl(url)) void openUrl(url);
};
