export type ConflictRegion = { base: string[]; local: string[]; remote: string[] };
export type MergeChunk = { type: 'ok'; lines: string[] } | ({ type: 'conflict' } & ConflictRegion);
export type Diff3Result = { clean: true; text: string } | { clean: false; chunks: MergeChunk[]; regions: ConflictRegion[] };

type Hunk = { oStart: number; oEnd: number; xStart: number; xEnd: number };
type SideHunk = Hunk & { side: 'local' | 'remote' };

const MAX_EDIT_DISTANCE = 2000;

export const splitLines = (text: string): string[] => {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g);
  return lines ?? [];
};

const sameRange = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((line, index) => line === right[index]);

const backtrack = (trace: Int32Array[], n: number, m: number): [number, number][] => {
  const matches: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const row = trace[d]!;
    const at = (diagonal: number): number => row[diagonal + d + 1]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      matches.push([x, y]);
    }
    if (d > 0) {
      x = prevX;
      y = prevY;
    }
  }
  return matches.reverse();
};

const myersMatches = (a: string[], b: string[]): [number, number][] | null => {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    if (d > MAX_EDIT_DISTANCE) return null;
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m);
    }
  }
  return null;
};

const hunksOf = (base: string[], side: string[]): Hunk[] => {
  const matches = myersMatches(base, side) ?? [];
  const hunks: Hunk[] = [];
  let o = 0;
  let x = 0;
  const end: [number, number] = [base.length, side.length];
  for (const [mo, mx] of [...matches, end]) {
    if (mo > o || mx > x) hunks.push({ oStart: o, oEnd: mo, xStart: x, xEnd: mx });
    o = mo + 1;
    x = mx + 1;
  }
  return hunks;
};

const keepsLength = (hunk: Hunk): boolean => hunk.oEnd - hunk.oStart === hunk.xEnd - hunk.xStart && hunk.oEnd > hunk.oStart;

const touches = (next: Hunk, group: Hunk[], regionEnd: number): boolean => {
  if (next.oStart < regionEnd) return true;
  if (next.oStart > regionEnd) return false;
  const last = group.filter((hunk) => hunk.oEnd === regionEnd);
  return !(keepsLength(next) && last.every(keepsLength));
};

export const diff3 = (baseText: string | null, localText: string, remoteText: string): Diff3Result => {
  if (localText === remoteText) return { clean: true, text: localText };
  if (baseText === null) {
    const region = { base: [], local: splitLines(localText), remote: splitLines(remoteText) };
    return { clean: false, chunks: [{ type: 'conflict', ...region }], regions: [region] };
  }
  if (baseText === localText) return { clean: true, text: remoteText };
  if (baseText === remoteText) return { clean: true, text: localText };
  const base = splitLines(baseText);
  const sides = { local: splitLines(localText), remote: splitLines(remoteText) };
  const hunks: SideHunk[] = [
    ...hunksOf(base, sides.local).map((hunk) => ({ ...hunk, side: 'local' as const })),
    ...hunksOf(base, sides.remote).map((hunk) => ({ ...hunk, side: 'remote' as const })),
  ].sort((left, right) => left.oStart - right.oStart || left.oEnd - right.oEnd);

  const chunks: MergeChunk[] = [];
  const pushOk = (lines: string[]) => {
    if (lines.length === 0) return;
    const last = chunks.at(-1);
    if (last?.type === 'ok') last.lines.push(...lines);
    else chunks.push({ type: 'ok', lines: [...lines] });
  };
  let cursor = 0;
  let index = 0;
  while (index < hunks.length) {
    const group: SideHunk[] = [hunks[index]!];
    let regionStart = hunks[index]!.oStart;
    let regionEnd = hunks[index]!.oEnd;
    index++;
    while (index < hunks.length && touches(hunks[index]!, group, regionEnd)) {
      regionEnd = Math.max(regionEnd, hunks[index]!.oEnd);
      group.push(hunks[index]!);
      index++;
    }
    regionStart = Math.min(regionStart, ...group.map((hunk) => hunk.oStart));
    pushOk(base.slice(cursor, regionStart));
    const contentOf = (side: 'local' | 'remote'): string[] | null => {
      const own = group.filter((hunk) => hunk.side === side);
      if (own.length === 0) return null;
      const first = own[0]!;
      const last = own.at(-1)!;
      return sides[side].slice(first.xStart - (first.oStart - regionStart), last.xEnd + (regionEnd - last.oEnd));
    };
    const local = contentOf('local');
    const remote = contentOf('remote');
    if (!local || !remote) pushOk(local ?? remote ?? []);
    else if (sameRange(local, remote)) pushOk(local);
    else chunks.push({ type: 'conflict', base: base.slice(regionStart, regionEnd), local, remote });
    cursor = regionEnd;
  }
  pushOk(base.slice(cursor));
  const regions = chunks.flatMap((chunk) => (chunk.type === 'conflict' ? [{ base: chunk.base, local: chunk.local, remote: chunk.remote }] : []));
  if (regions.length === 0) return { clean: true, text: chunks.flatMap((chunk) => (chunk.type === 'ok' ? chunk.lines : [])).join('') };
  return { clean: false, chunks, regions };
};
