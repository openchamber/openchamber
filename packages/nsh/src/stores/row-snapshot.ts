import type { ReadonlyListSource } from "nsh";

import type { Row } from "../chat/rows";

export const KEPT_CHATS = 4;
export const KEPT_READS = 20;

export type Span = readonly [at: number, removed: number, inserted: number];

export type RowSnapshot = ReadonlyListSource<Row> & { readonly rows: readonly Row[]; readonly version: number };

let versions = 0;

export function snapshotOf(rows: readonly Row[], previous: number | null, span: Span | null): RowSnapshot {
  return {
    rows,
    version: (versions += 1),
    length: rows.length,
    at: (index) => rows[index],
    spliceFrom: (prior) => (span !== null && previous !== null && "version" in prior && prior.version === previous ? span : undefined),
  };
}

export function spanBetween(old: readonly Row[], next: readonly Row[], head = 0): Span | null {
  let same = head;
  const shorter = Math.min(old.length, next.length);
  while (same < shorter && old[same] === next[same]) same += 1;
  if (same === old.length && same === next.length) return null;
  let tail = 0;
  while (tail < shorter - same && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  return [same, old.length - same - tail, next.length - same - tail];
}
