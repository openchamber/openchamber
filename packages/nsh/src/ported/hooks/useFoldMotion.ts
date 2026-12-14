import React from "react";
import type { RenderRow, ToggleTurnActivity } from "@/components/chat/timeline/types";

export type FoldMotionListHandle = {
  isAboveViewport: (rowKey: string) => boolean;
  captureFold: (rowKey: string, inside: ReadonlySet<string>) => (() => void) | null;
  captureShift: (inside: ReadonlySet<string>) => ((next: readonly string[]) => void) | null;
  stop: () => void;
};

type FoldGroup = { key: string; inside: ReadonlySet<string> };
const NO_ROWS: ReadonlySet<string> = new Set();

const foldLineKey = (key: string): string | undefined =>
  key.startsWith("line:") || key.startsWith("group:") || key.startsWith("earlier:") ? key : undefined;

function rowsInFold(rows: readonly RenderRow[], key: string): ReadonlySet<string> {
  const index = rows.findIndex((row) => row.key === key);
  const fold = rows[index];
  if (!fold || fold.kind === "ungrouped") return NO_ROWS;
  const inside = new Set<string>();
  const hidden = fold.kind === "earlier-lines" ? new Set(fold.hiddenTurnIds) : NO_ROWS;
  for (let next = index + 1; next < rows.length; next++) {
    const row = rows[next];
    if (row.kind === "ungrouped" || (row.depth <= fold.depth && !hidden.has(row.entry.turn.turnId))) break;
    inside.add(row.key);
  }
  return inside;
}

function selfClosedGroup(previous: readonly RenderRow[], next: readonly RenderRow[]): FoldGroup | undefined {
  const row = previous.findLast((candidate) => candidate.kind === "turn-group");
  if (!row?.preview) return undefined;
  const inside = rowsInFold(previous, row.key);
  return inside.size > 0 && next.some((candidate) => candidate.key === row.key) && rowsInFold(next, row.key).size === 0
    ? { key: row.key, inside }
    : undefined;
}

function settledFold(previous: readonly RenderRow[], next: readonly RenderRow[]): FoldGroup | undefined {
  const fold = next.findLast((candidate) => candidate.kind === "turn-fold");
  if (!fold || fold.live) return undefined;
  const before = previous.find((candidate) => candidate.key === fold.key);
  if (before?.kind !== "turn-fold" || !before.live) return undefined;
  const kept = new Set(next.map((row) => row.key));
  const { turnId } = fold.entry.turn;
  const inside = new Set(previous.flatMap((row) => row.kind !== "ungrouped" && row.entry.turn.turnId === turnId && !kept.has(row.key) ? [row.key] : []));
  return inside.size > 0 ? { key: fold.key, inside } : undefined;
}

function shiftedGroup(previous: readonly RenderRow[], next: readonly RenderRow[]): FoldGroup | undefined {
  const row = previous.findLast((candidate) => candidate.kind === "turn-group");
  if (!row?.preview) return undefined;
  const before = rowsInFold(previous, row.key);
  const after = rowsInFold(next, row.key);
  if (before.size === 0 || after.size === 0) return undefined;
  const firstOf = (rows: readonly RenderRow[], keys: ReadonlySet<string>) => {
    const first = rows.find((candidate) => keys.has(candidate.key) && candidate.kind === "turn-message");
    return first?.kind === "turn-message" ? `${first.key}|${first.slice?.from?.partId ?? ""}` : undefined;
  };
  return firstOf(previous, before) === firstOf(next, after) ? undefined : { key: row.key, inside: before };
}

export function useFoldMotion(
  listRef: React.RefObject<FoldMotionListHandle | null>,
  sessionKey: string,
  rows: readonly RenderRow[],
  expansion: ReadonlyMap<string, boolean>,
  toggle: ToggleTurnActivity,
) {
  const fold = React.useRef<{ list: FoldMotionListHandle; play: () => void } | null>(null);
  const shift = React.useRef<{ list: FoldMotionListHandle; key: string; play: (next: readonly string[]) => void } | null>(null);
  const moving = React.useRef<FoldMotionListHandle | null>(null);
  const frame = React.useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const current = React.useRef({ expansion, rows });
  current.current = { expansion, rows };

  React.useLayoutEffect(() => {
    const start = fold.current;
    const change = shift.current;
    const list = listRef.current;
    fold.current = null;
    shift.current = null;
    if (!list || (!start && !change)) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (listRef.current !== list) return;
      if (start?.list === list) {
        moving.current = list;
        start.play();
      } else if (!start && change?.list === list) {
        moving.current = list;
        change.play([...rowsInFold(rows, change.key)]);
      }
    });
  }, [expansion, listRef, rows]);

  React.useLayoutEffect(() => () => {
    fold.current = null;
    shift.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    moving.current?.stop();
    moving.current = null;
  }, [sessionKey]);

  const captureSelfClosing = React.useCallback((previous: readonly RenderRow[], next: readonly RenderRow[]) => {
    const list = listRef.current;
    if (!list) return;
    const closed = !fold.current ? settledFold(previous, next) ?? selfClosedGroup(previous, next) : undefined;
    if (closed && !list.isAboveViewport(closed.key)) {
      const play = list.captureFold(closed.key, closed.inside);
      fold.current = play ? { list, play } : null;
    }
    const shifted = !fold.current ? shiftedGroup(previous, next) : undefined;
    const play = shifted ? list.captureShift(shifted.inside) : null;
    shift.current = shifted && play ? { list, key: shifted.key, play } : null;
  }, [listRef]);

  const toggleWithMotion = React.useCallback<ToggleTurnActivity>((key, options) => {
    const list = listRef.current;
    const line = options?.deep ? undefined : foldLineKey(key);
    const { rows, expansion } = current.current;
    const open = expansion.get(key) === true || rows.some((row) => row.kind === "turn-group" && row.key === key && row.open);
    const play = list && line ? list.captureFold(line, open ? rowsInFold(rows, line) : NO_ROWS) : null;
    fold.current = list && play ? { list, play } : null;
    toggle(key, options);
  }, [listRef, toggle]);

  return { toggle: toggleWithMotion, captureSelfClosing };
}
