import { cleanup, untracked, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import { direction } from "../lib/i18n";

const COMMENT_DELAY_MS = 220;
const COMMENT_TOP_INSET = 48;
const COMMENT_EDGE_INSET = 220;
const COMMENT_GAP = 6;
const CELL_START_PADDING = 8;
const CELL_TOP_PADDING = 4;

type CommentAnchor = { x: number; y: number };
export type TableComment = { key: string; quote: string; anchor: CommentAnchor };

async function selectionAnchor(grid: ViewRef, cells: readonly ViewRef[], rtl: boolean, windowWidth: number): Promise<CommentAnchor | null> {
  const [frame, ...boxes] = await Promise.all([grid.measure(), ...cells.map((cell) => cell.measure())]);
  if (!frame) return null;
  const frameLeft = frame.pagePosition.x;
  const frameTop = frame.pagePosition.y;
  const frameRight = frameLeft + frame.bounds.size.width;
  const frameBottom = frameTop + frame.bounds.size.height;
  const shown = boxes.flatMap((box) => {
    if (!box) return [];
    const left = box.pagePosition.x - (rtl ? 0 : CELL_START_PADDING);
    const top = box.pagePosition.y - CELL_TOP_PADDING;
    const right = box.pagePosition.x + box.bounds.size.width + (rtl ? CELL_START_PADDING : 0);
    const bottom = box.pagePosition.y + box.bounds.size.height + CELL_TOP_PADDING;
    return bottom > frameTop + COMMENT_TOP_INSET && top < frameBottom ? [{ left, top, right }] : [];
  });
  if (shown.length === 0) return null;
  const left = Math.max(frameLeft, Math.min(...shown.map((cell) => cell.left)));
  const right = Math.min(frameRight, Math.max(...shown.map((cell) => cell.right)));
  const top = Math.max(frameTop + COMMENT_TOP_INSET, Math.min(...shown.map((cell) => cell.top)));
  return {
    x: Math.min(windowWidth - COMMENT_EDGE_INSET, Math.max(COMMENT_EDGE_INSET, (left + right) / 2)),
    y: top - COMMENT_GAP,
  };
}

export function createCommentPlacer(options: {
  grid: () => ViewRef | undefined;
  isSelected: (row: number, column: number) => boolean;
  selection: () => Omit<TableComment, "anchor">;
  shown: () => TableComment | null;
  show: (comment: TableComment | null) => void;
}) {
  const cells = new Set<{ view: ViewRef; row: number; column: number }>();
  let latest = 0;
  const place = async () => {
    const request = latest += 1;
    const grid = options.grid();
    const { key, quote } = options.selection();
    if (!grid || !quote) return;
    const selected = [...cells].filter(({ row, column }) => options.isSelected(row, column));
    const anchor = await selectionAnchor(grid, selected.map(({ view }) => view), direction() === "rtl", windowSize().width);
    if (request === latest) options.show(anchor && { key, quote, anchor });
  };
  return {
    track: (view: ViewRef, row: number, column: number) => {
      const cell = { view, row, column };
      cells.add(cell);
      cleanup(() => cells.delete(cell));
    },
    schedule: () => {
      const timer = setTimeout(() => void untracked(place), COMMENT_DELAY_MS);
      return () => {
        clearTimeout(timer);
        latest += 1;
      };
    },
    follow: () => untracked(() => { if (options.shown()) void place(); }),
  };
}
