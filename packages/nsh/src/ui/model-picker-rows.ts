import { platform } from "nsh";
import { scaled, textLine } from "./root-size";

type SizedRow = { kind: "model" | "action" | "not-selected" | "no-results" } | { kind: "header"; spaced: boolean };

export type RowSizeKind = "model" | "header" | "header-spaced" | "action" | "not-selected" | "no-results";

export const stickyHeaderHeight = () => scaled(32);
const plainRow = () => scaled(12) + textLine(18);
const TOUCH_ROW_HEIGHT = 44;
const TOUCH_NO_RESULTS_HEIGHT = 56;

export const ROW_HEIGHTS = {
  model: plainRow,
  header: plainRow,
  "header-spaced": () => plainRow() + scaled(8),
  action: plainRow,
  "not-selected": plainRow,
  // React's empty row is its text's 18 pt line over `py-4`, so the list grows to 50, not the estimate's 56.
  "no-results": () => scaled(32) + textLine(18),
} satisfies Record<RowSizeKind, () => number>;

export const rowSizeKind = (row: SizedRow): RowSizeKind => (row.kind === "header" ? (row.spaced ? "header-spaced" : "header") : row.kind);

const isTouch = () => platform.idiom === "phone" || platform.idiom === "pad";

export const rowHeight = (row: SizedRow): number => {
  if (!isTouch()) return ROW_HEIGHTS[rowSizeKind(row)]();
  if (row.kind === "no-results") return scaled(TOUCH_NO_RESULTS_HEIGHT);
  return row.kind === "model" || row.kind === "action" ? scaled(TOUCH_ROW_HEIGHT) : ROW_HEIGHTS[rowSizeKind(row)]();
};

export const rowsHeight = (rows: readonly SizedRow[]): number => rows.reduce((sum, row) => sum + rowHeight(row), 0);

export type RowReveal = "start" | "end" | null;

export function rowReveal(rows: readonly SizedRow[], rowIndex: number, viewport: { offset: number; height: number; covered: number }): RowReveal {
  const start = rowsHeight(rows.slice(0, rowIndex));
  const { offset, height, covered } = viewport;
  if (offset > 0 && start - covered < offset) return "start";
  return start + rowHeight(rows[rowIndex]) > offset + height ? "end" : null;
}
