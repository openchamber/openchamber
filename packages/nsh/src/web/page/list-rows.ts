import type { Value } from "./dom";

export type Span = readonly [at: number, removed: number, inserted: number];
export type RowSource = { readonly length: number; at(index: number): Value; spliceFrom?(previous: RowSource): Span | undefined };
export type KeyOf = (item: Value, index: number) => Value;
export type Row<Cell> = { size?: number; cell?: Cell };

export type Rows<Cell> = ReturnType<typeof createRows<Cell>>;

export function createRows<Cell>() {
  let rows: Row<Cell>[] = [];
  let tops: number[] = [0];
  let known = 0;
  let estimate = 50;
  const sizeOf = (index: number) => rows[index]?.size ?? estimate;
  const top = (index: number) => {
    const at = Math.max(0, Math.min(index, rows.length));
    for (; known < at; known++) tops[known + 1] = tops[known]! + sizeOf(known);
    return tops[at]!;
  };
  const stale = (index: number) => { known = Math.min(known, index); };

  const replace = ([at, removed, inserted]: Span) => {
    const fresh = Array.from({ length: inserted }, (): Row<Cell> => ({}));
    rows = [...rows.slice(0, at), ...fresh, ...rows.slice(at + removed)];
    stale(at);
  };
  const match = (old: RowSource, next: RowSource, keyOf: KeyOf | undefined, [at, removed, inserted]: Span) => {
    const key = (item: Value, index: number) => keyOf ? keyOf(item, index) : item;
    const same = (i: number, j: number) => {
      const before = old.at(i);
      const after = next.at(j);
      return before === after || (keyOf !== undefined && keyOf(before, i) === keyOf(after, j));
    };
    let start = at;
    let oldEnd = at + removed;
    let nextEnd = at + inserted;
    while (start < oldEnd && start < nextEnd && same(start, start)) start++;
    while (oldEnd > start && nextEnd > start && same(oldEnd - 1, nextEnd - 1)) {
      oldEnd--;
      nextEnd--;
    }
    if (oldEnd === start || nextEnd === start) return replace([start, oldEnd - start, nextEnd - start]);
    const held = new Map<Value, Row<Cell>[]>();
    for (let i = oldEnd - 1; i >= start; i--) {
      const id = key(old.at(i), i);
      const waiting = held.get(id);
      if (waiting) waiting.push(rows[i]!);
      else held.set(id, [rows[i]!]);
    }
    const middle: Row<Cell>[] = [];
    for (let i = start; i < nextEnd; i++) middle.push(held.get(key(next.at(i), i))?.pop() ?? {});
    rows = [...rows.slice(0, start), ...middle, ...rows.slice(oldEnd)];
    stale(start);
  };

  return {
    get count() { return rows.length; },
    sizeOf,
    top,
    total: () => top(rows.length),
    cell: (index: number) => rows[index]?.cell,
    hold(index: number, cell: Cell | undefined) { rows[index]!.cell = cell; },
    each(visit: (cell: Cell, index: number) => void) {
      rows.forEach(({ cell }, index) => { if (cell !== undefined) visit(cell, index); });
    },
    follow(old: RowSource | undefined, next: RowSource, keyOf: KeyOf | undefined) {
      if (!old || rows.length === 0) return replace([0, rows.length, next.length]);
      const span = next.spliceFrom?.(old) ?? [0, old.length, next.length];
      if (span[1] > 0 && span[2] > 0) match(old, next, keyOf, span);
      else replace(span);
    },
    measured(index: number, size: number): boolean {
      const row = rows[index];
      if (!row || row.size === size) return false;
      row.size = size;
      stale(index);
      return true;
    },
    guess(size: number) {
      if (size === estimate) return;
      estimate = size;
      stale(0);
    },
    at(y: number): number {
      let low = 0;
      let high = rows.length - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (top(middle) <= y) low = middle;
        else high = middle - 1;
      }
      return Math.max(0, low);
    },
  };
}

export type Viewability = { area?: number; visible?: number };

export function viewable<Cell>(rows: Rows<Cell>, start: number, height: number, { area, visible }: Viewability): readonly [number, number] {
  const none = [-1, -1] as const;
  const end = start + height;
  if (rows.count === 0 || height <= 0 || end < 0 || start > rows.total()) return none;
  const counts = (index: number) => {
    const from = rows.top(index);
    const size = rows.sizeOf(index);
    if (from >= start && from + size <= end) return true;
    const shown = Math.max(0, Math.min(from + size, end) - Math.max(from, start));
    const least = area ?? visible ?? 0;
    return least > 0 ? shown / (area === undefined ? Math.max(size, 1e-6) : height) >= least : shown > 0;
  };
  let first = rows.at(Math.max(0, start));
  let last = rows.at(Math.max(0, end));
  while (first <= last && !counts(first)) first++;
  while (last >= first && !counts(last)) last--;
  return first <= last ? [first, last] : none;
}
