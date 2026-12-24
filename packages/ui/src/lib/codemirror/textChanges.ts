import { EditorSelection, Transaction, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state';

type LineRange = [fromA: number, toA: number, fromB: number, toB: number];

const LINE_DIFF_STEP_BUDGET = 500_000;

const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

const lineOffsets = (lines: readonly string[]): number[] => {
  const offsets = [0];
  for (const line of lines) offsets.push(offsets[offsets.length - 1] + line.length);
  return offsets;
};

const myersDifferingLines = (a: readonly string[], b: readonly string[]): LineRange[] | null => {
  const rows: Int32Array[] = [];
  let steps = 0;
  for (let d = 0; steps <= LINE_DIFF_STEP_BUDGET; d += 1) {
    const last = rows[d - 1];
    const row = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      let x = d === 0 ? 0 : k === -d || (k !== d && last[k + d - 2] < last[k + d]) ? last[k + d] : last[k + d - 2] + 1;
      const start = x;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x += 1;
      steps += 1 + x - start;
      row[k + d] = x;
      if (x >= a.length && x - k >= b.length) {
        rows.push(row);
        return backtrack(rows, a.length, b.length);
      }
    }
    rows.push(row);
  }
  return null;
};

const backtrack = (rows: readonly Int32Array[], x: number, y: number): LineRange[] => {
  const ranges: LineRange[] = [];
  for (let d = rows.length - 1; d > 0; d -= 1) {
    const last = rows[d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && last[k + d - 2] < last[k + d]);
    const fromA = down ? last[k + d] : last[k + d - 2];
    const fromB = fromA - (down ? k + 1 : k - 1);
    const toA = down ? fromA : fromA + 1;
    const toB = toA - k;
    const later = ranges[ranges.length - 1];
    if (later && later[0] === toA && later[2] === toB) {
      later[0] = fromA;
      later[2] = fromB;
    } else {
      ranges.push([fromA, toA, fromB, toB]);
    }
    x = fromA;
    y = fromB;
  }
  return ranges.reverse();
};

const narrowed = (current: string, from: number, to: number, insert: string): ChangeSpec => {
  let head = 0;
  while (from + head < to && head < insert.length && current.charCodeAt(from + head) === insert.charCodeAt(head)) head += 1;
  let tail = 0;
  while (to - tail > from + head && insert.length - tail > head
    && current.charCodeAt(to - 1 - tail) === insert.charCodeAt(insert.length - 1 - tail)) tail += 1;
  return { from: from + head, to: to - tail, insert: insert.slice(head, insert.length - tail) };
};

const changesBetween = (current: string, next: string): ChangeSpec[] => {
  const a = linesOf(current);
  const b = linesOf(next);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const middleA = a.slice(head, a.length - tail);
  const middleB = b.slice(head, b.length - tail);
  const ranges = myersDifferingLines(middleA, middleB) ?? [[0, middleA.length, 0, middleB.length]];
  const offsetsA = lineOffsets(a);
  const offsetsB = lineOffsets(b);
  return ranges.map(([fromA, toA, fromB, toB]) => narrowed(
    current,
    offsetsA[head + fromA],
    offsetsA[head + toA],
    next.slice(offsetsB[head + fromB], offsetsB[head + toB]),
  ));
};

export const hostValueUpdate = (state: EditorState, current: string, value: string): TransactionSpec => {
  const changes = state.changes(changesBetween(current, state.toText(value).toString()));
  const ranges = state.selection.ranges.map((range) => {
    const from = changes.mapPos(range.from, 1);
    const to = Math.max(from, changes.mapPos(range.to, -1));
    return range.anchor === range.from ? EditorSelection.range(from, to) : EditorSelection.range(to, from);
  });
  return {
    changes,
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    annotations: Transaction.addToHistory.of(false),
  };
};
