export type LineHunk = {
  kind: "added" | "modified" | "deleted";
  /** First line of the change in the current text, from 0. A deletion sits before this line. */
  line: number;
  /** Lines of the current text the change covers; 0 for a deletion. */
  count: number;
};

type Op = 0 | 1 | 2; // 0 keep, 1 delete from the baseline, 2 insert into the current text

// The trace keeps one diagonal array per edit step; this bounds its memory.
const TRACE_BUDGET = 20_000_000;

function myers(a: readonly string[], b: readonly string[]): Op[] | null {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const maxD = Math.min(max, Math.floor(TRACE_BUDGET / (2 * max + 1)));
  const offset = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= maxD; d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m, offset, d);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], n: number, m: number, offset: number, steps: number): Op[] {
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = steps; d > 0; d -= 1) {
    const v = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]);
    const prevK = down ? k + 1 : k - 1;
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push(0);
      x -= 1;
      y -= 1;
    }
    ops.push(down ? 2 : 1);
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    ops.push(0);
    x -= 1;
    y -= 1;
  }
  return ops.reverse();
}

/** The changed blocks of `current` against `baseline`, line by line, as a version-control gutter shows them. */
export function diffLines(baseline: string, current: string): LineHunk[] {
  if (baseline === current) return [];
  // An empty text has no lines: a new file is all added, an emptied one all deleted.
  const a = baseline === "" ? [] : baseline.split("\n");
  const b = current === "" ? [] : current.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const ops = myers(a.slice(start, endA), b.slice(start, endB));
  if (!ops) {
    const count = endB - start;
    return [{ kind: count === 0 ? "deleted" : endA === start ? "added" : "modified", line: start, count }];
  }
  const hunks: LineHunk[] = [];
  let line = start;
  let added = 0;
  let deleted = 0;
  const flush = () => {
    if (added + deleted === 0) return;
    hunks.push({ kind: added === 0 ? "deleted" : deleted === 0 ? "added" : "modified", line: line - added, count: added });
    added = 0;
    deleted = 0;
  };
  for (const op of ops) {
    if (op === 0) {
      flush();
      line += 1;
    } else if (op === 1) {
      deleted += 1;
    } else {
      added += 1;
      line += 1;
    }
  }
  flush();
  return hunks;
}
