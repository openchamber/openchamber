export type LineHunk = {
  kind: "added" | "modified" | "deleted";
  /** First line of the change in the current text, from 0. A deletion sits before this line. */
  line: number;
  /** Lines of the current text the change covers; 0 for a deletion. */
  count: number;
  original: string;
};

type Op = 0 | 1 | 2; // 0 keep, 1 delete from the baseline, 2 insert into the current text

const MAX_EDITS = 3_000;
const UNREACHED = -1;

function insertsAt(v: Int32Array, center: number, k: number, d: number, n: number, m: number): boolean | null {
  const left = k > -d ? v[center + k - 1] : UNREACHED;
  const above = k < d ? v[center + k + 1] : UNREACHED;
  const removes = left !== UNREACHED && left < n;
  const inserts = above !== UNREACHED && above - k - 1 < m;
  if (!removes && !inserts) return null;
  return !removes || (inserts && left < above);
}

function myers(a: readonly string[], b: readonly string[]): Op[] | null {
  const n = a.length;
  const m = b.length;
  const maxD = Math.min(n + m, MAX_EDITS);
  const offset = maxD + 1;
  const v = new Int32Array(2 * maxD + 3).fill(UNREACHED);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= maxD; d += 1) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const inserts = d === 0 ? true : insertsAt(v, offset, k, d, n, m);
      if (inserts === null) {
        v[offset + k] = UNREACHED;
        continue;
      }
      let x = d === 0 ? 0 : inserts ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m, d);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], n: number, m: number, steps: number): Op[] {
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = steps; d > 0; d -= 1) {
    const v = trace[d];
    const k = x - y;
    const inserts = insertsAt(v, d + 1, k, d, n, m) === true;
    const prevK = inserts ? k + 1 : k - 1;
    const prevX = v[d + 1 + prevK];
    const prevY = prevX - prevK;
    const startX = inserts ? prevX : prevX + 1;
    while (x > startX) {
      ops.push(0);
      x -= 1;
    }
    ops.push(inserts ? 2 : 1);
    x = prevX;
    y = prevY;
  }
  while (x > 0) {
    ops.push(0);
    x -= 1;
  }
  return ops.reverse();
}

export const terminatedLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The changed blocks of `current` against `baseline`, line by line, as a version-control gutter shows them. */
export function diffLines(baseline: string, current: string): LineHunk[] {
  if (baseline === current) return [];
  const a = terminatedLines(baseline);
  const b = terminatedLines(current);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  const ops = myers(a.slice(start), b.slice(start));
  if (!ops) {
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA -= 1;
      endB -= 1;
    }
    const count = endB - start;
    return [{ kind: count === 0 ? "deleted" : endA === start ? "added" : "modified", line: start, count, original: a.slice(start, endA).join("") }];
  }
  const hunks: LineHunk[] = [];
  let line = start;
  let baseLine = start;
  let added = 0;
  let deleted = 0;
  const flush = () => {
    if (added + deleted === 0) return;
    hunks.push({ kind: added === 0 ? "deleted" : deleted === 0 ? "added" : "modified", line: line - added, count: added, original: a.slice(baseLine - deleted, baseLine).join("") });
    added = 0;
    deleted = 0;
  };
  for (const op of ops) {
    if (op === 0) {
      flush();
      line += 1;
      baseLine += 1;
    } else if (op === 1) {
      deleted += 1;
      baseLine += 1;
    } else {
      added += 1;
      line += 1;
    }
  }
  flush();
  return hunks;
}
