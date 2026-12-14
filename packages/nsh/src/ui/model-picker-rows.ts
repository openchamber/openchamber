import { platform } from "nsh";

type SizedRow = { kind: "model" | "action" | "not-selected" | "no-results" } | { kind: "header"; spaced: boolean };

export type RowSizeKind = "model" | "header" | "header-spaced" | "action" | "not-selected" | "no-results";

const TOUCH_ROW_HEIGHT = 44;

export const ROW_HEIGHTS = {
  model: 31,
  header: 30,
  "header-spaced": 38,
  action: 31,
  "not-selected": 31,
  "no-results": 56,
} satisfies Record<RowSizeKind, number>;

export const rowSizeKind = (row: SizedRow): RowSizeKind => (row.kind === "header" ? (row.spaced ? "header-spaced" : "header") : row.kind);

const isTouch = () => platform.idiom === "phone" || platform.idiom === "pad";

export const rowHeight = (row: SizedRow): number =>
  (row.kind === "model" || row.kind === "action") && isTouch() ? TOUCH_ROW_HEIGHT : ROW_HEIGHTS[rowSizeKind(row)];

export const rowsHeight = (rows: readonly SizedRow[]): number => rows.reduce((sum, row) => sum + rowHeight(row), 0);

export type RowReveal = "start" | "end" | null;

export function rowReveal(rows: readonly SizedRow[], rowIndex: number, viewport: { offset: number; height: number; covered: number }): RowReveal {
  const start = rowsHeight(rows.slice(0, rowIndex));
  const { offset, height, covered } = viewport;
  if (offset > 0 && start - covered < offset) return "start";
  return start + rowHeight(rows[rowIndex]) > offset + height ? "end" : null;
}
