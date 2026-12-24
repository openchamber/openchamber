import { effect, signal, untracked } from "nsh";
import type { ScrollRef, Signal, ViewRef } from "nsh";

import type { SidebarScrollRequest } from "./machine-checkout-scroll";
import { singleFlight, type RowDragScroll } from "./row-drag-scroll";
import type { SessionSidebarHeldRow } from "./session-sidebar-rows";
import type { SidebarBlockDragSource, SidebarBlockSortable } from "./sortable-sidebar-section";

type Rect = { x: number; y: number; width: number; height: number };
type BlockDrag = { source: SidebarBlockDragSource; input: "keyboard" | "pointer"; start: Rect | null; offset: number; overKey: string };

export type SidebarBlockDragsInput = {
  rowIndex: (key: string) => number;
  sortableKeys: (sortGroup: string) => readonly string[];
  rowsChanged: () => object;
  scrollRequest: Signal<SidebarScrollRequest | null>;
  scroller: () => ScrollRef | null;
  dragScroll: RowDragScroll;
  heldRowRef: { current: SessionSidebarHeldRow | null };
  onFold: (kind: SidebarBlockDragSource["type"] | null) => void;
  onDrop: (source: SidebarBlockDragSource, overKey: string) => void;
};

const SORT_TRANSITION: NonNullable<SidebarBlockSortable["transition"]> = { duration: 160, easing: "cubic-bezier(0.25, 1, 0.5, 1)" };

const measure = async (node: ViewRef | null | undefined): Promise<Rect | null> => {
  const measured = await node?.measure();
  return measured ? { ...measured.pagePosition, ...measured.bounds.size } : null;
};

export function closestRow(center: number, rects: ReadonlyMap<string, { y: number; height: number }>, keys: readonly string[]): string | null {
  let closest: string | null = null;
  let distance = Infinity;
  for (const key of keys) {
    const rect = rects.get(key);
    if (!rect) continue;
    const next = Math.abs(rect.y + rect.height / 2 - center);
    if (next >= distance) continue;
    closest = key;
    distance = next;
  }
  return closest;
}

function gapBeside(rowKey: string, direction: 1 | -1, rects: ReadonlyMap<string, { y: number; height: number }>, keys: readonly string[]): number {
  const at = keys.indexOf(rowKey);
  const current = rects.get(rowKey);
  const between = (step: 1 | -1) => {
    const neighbour = rects.get(keys[at + step] ?? "");
    if (!current || !neighbour) return undefined;
    return step === 1 ? neighbour.y - current.y - current.height : current.y - neighbour.y - neighbour.height;
  };
  return between(direction) ?? between(direction === 1 ? -1 : 1) ?? 0;
}

export function sidebarBlockDrags(input: SidebarBlockDragsInput) {
  const drag = signal<BlockDrag | null>(null);
  const blocks = new Set<SidebarBlockDragSource>();
  let rects: ReadonlyMap<string, Rect> = new Map();

  const hold = (rowKey: string, scrollerTop: number, rowTop: number) => {
    input.heldRowRef.current = { key: rowKey, offset: rowTop - scrollerTop };
  };
  const fold = (kind: SidebarBlockDragSource["type"] | null) => {
    input.onFold(kind);
    requestAnimationFrame(() => { input.heldRowRef.current = null; });
  };
  const placed = (current: BlockDrag, offset: number) => {
    const list = input.dragScroll.bounds();
    if (!current.start || !list) return offset;
    return Math.min(Math.max(offset, list.top - current.start.y), list.bottom - current.start.y - current.start.height);
  };
  const settle = (current: BlockDrag): BlockDrag => {
    if (!current.start) return current;
    if (current.input === "keyboard") {
      const target = rects.get(current.overKey);
      return target ? { ...current, offset: placed(current, target.y - current.start.y) } : current;
    }
    const center = current.start.y + placed(current, current.offset) + current.start.height / 2;
    return { ...current, overKey: closestRow(center, rects, input.sortableKeys(current.source.sortGroup)) ?? current.overKey };
  };
  const remeasure = singleFlight(async () => {
    const current = untracked(drag);
    if (!current) return;
    const measured = await Promise.all([...blocks].filter((block) => block.sortGroup === current.source.sortGroup)
      .map(async (block) => [block.rowKey, await measure(block.element())] as const));
    const latest = untracked(drag);
    if (latest?.source !== current.source) return;
    rects = new Map(measured.flatMap(([key, rect]) => (rect ? [[key, rect] as const] : [])));
    drag.set(settle(latest));
  });
  effect(() => {
    input.rowsChanged();
    if (!untracked(drag)) return;
    let frame = requestAnimationFrame(() => {
      remeasure();
      frame = requestAnimationFrame(remeasure);
    });
    return () => cancelAnimationFrame(frame);
  });

  const sortable = (rowKey: string): SidebarBlockSortable => ({
    get isDragging() { return drag()?.source.rowKey === rowKey; },
    get isSorting() { return drag() !== null; },
    get transition() {
      const current = drag();
      return current && current.source.rowKey !== rowKey ? SORT_TRANSITION : undefined;
    },
    get translate() {
      const current = drag();
      if (!current) return undefined;
      if (current.source.rowKey === rowKey) return { x: 0, y: placed(current, current.offset) };
      const at = input.rowIndex(rowKey);
      const from = input.rowIndex(current.source.rowKey);
      const over = input.rowIndex(current.overKey);
      const height = current.start?.height ?? 0;
      const gap = (direction: 1 | -1) => gapBeside(rowKey, direction, rects, input.sortableKeys(current.source.sortGroup));
      if (at > from && at <= over) return { x: 0, y: -height - gap(-1) };
      return { x: 0, y: at < from && at >= over ? height + gap(1) : 0 };
    },
    register: (source) => {
      blocks.add(source);
      if (untracked(drag)) remeasure();
      return () => { blocks.delete(source); };
    },
    start: (source, by) => {
      if (drag()) return false;
      rects = new Map();
      drag.set({ source, input: by, start: null, offset: 0, overKey: source.rowKey });
      void Promise.all([measure(source.element()), measure(input.scroller())]).then(([row, list]) => {
        const current = drag();
        if (current?.source !== source) return;
        if (!row || !list) {
          drag.set(null);
          return;
        }
        const start = { ...row, y: Math.max(row.y, list.y) };
        drag.set({ ...current, start });
        const center = start.y + start.height / 2;
        input.dragScroll.begin(by === "pointer" ? center : null, remeasure);
        if (by === "pointer" && current.offset !== 0) input.dragScroll.move(center + current.offset);
        hold(source.rowKey, list.y, start.y);
        fold(source.type);
        remeasure();
      });
      return true;
    },
    move: (source, offset) => {
      const current = drag();
      if (current?.source !== source) return;
      if (current.start) input.dragScroll.move(current.start.y + current.start.height / 2 + offset);
      drag.set(settle({ ...current, offset }));
    },
    step: (source, direction) => {
      const current = drag();
      if (current?.source !== source) return;
      const keys = input.sortableKeys(source.sortGroup);
      const next = keys[keys.indexOf(current.overKey) + direction];
      if (next === undefined) return;
      const target = rects.get(next);
      const list = input.dragScroll.bounds();
      drag.set(settle({ ...current, overKey: next }));
      if (!target || !list || target.y < list.top || target.y + target.height > list.bottom) {
        input.scrollRequest.update((request) => ({ index: input.rowIndex(next), id: (request?.id ?? 0) + 1 }));
      }
    },
    finish: (source, commit) => {
      const current = drag();
      if (current?.source !== source) return;
      const moved = commit && current.overKey !== source.rowKey;
      const list = input.dragScroll.bounds();
      const offset = moved ? placed(current, current.offset) : 0;
      input.dragScroll.end();
      drag.set(null);
      input.scrollRequest.set(null);
      if (moved) input.onDrop(source, current.overKey);
      if (!current.start) return;
      if (list) hold(source.rowKey, list.top, current.start.y + offset);
      fold(null);
    },
  });

  return { drag, sortable, offset: (current: BlockDrag) => placed(current, current.offset) };
}
