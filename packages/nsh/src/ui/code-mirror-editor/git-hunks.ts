import type { EditorEdit } from "nsh/base";

import { diffLines, terminatedLines } from "./line-diff";
import type { LineHunk } from "./line-diff";

export function shownOriginal({ original }: LineHunk): string[] {
  const lines = original.replace(/\n$/, "").split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

export function hunkAtLine(hunks: readonly LineHunk[], line: number): LineHunk | null {
  return hunks.find((hunk) => hunk.count > 0 && line >= hunk.line && line < hunk.line + hunk.count)
    ?? hunks.find((hunk) => hunk.count === 0 && line === Math.max(0, hunk.line - 1))
    ?? hunks.find((hunk) => hunk.count === 0 && line === hunk.line)
    ?? null;
}

function mapLine(edits: readonly LineHunk[], line: number, side: "start" | "end"): number {
  let shift = 0;
  for (const edit of edits) {
    const removed = terminatedLines(edit.original).length;
    const from = edit.line - shift;
    if (from > line || (from === line && (removed > 0 || side === "start"))) break;
    if (from + removed > line) return side === "start" ? edit.line : edit.line + edit.count;
    shift += edit.count - removed;
  }
  return line + shift;
}

export function mapHunk(before: string, after: string, hunk: LineHunk): LineHunk {
  if (before === after) return hunk;
  const edits = diffLines(before, after);
  const line = mapLine(edits, hunk.line, "start");
  return { ...hunk, line, count: Math.max(0, mapLine(edits, hunk.line + hunk.count, "end") - line) };
}

export function matchingHunk(hunks: readonly LineHunk[], open: LineHunk): LineHunk | null {
  return hunks.find((hunk) => hunk.line <= open.line + open.count && open.line <= hunk.line + hunk.count) ?? null;
}

export function revertHunkEdit(current: string, hunk: LineHunk): EditorEdit {
  const lines = current.split("\n");
  const end = hunk.line + hunk.count;
  return {
    range: {
      start: { line: hunk.line, column: 0 },
      end: end < lines.length ? { line: end, column: 0 } : { line: lines.length - 1, column: lines[lines.length - 1].length },
    },
    text: hunk.original,
  };
}
