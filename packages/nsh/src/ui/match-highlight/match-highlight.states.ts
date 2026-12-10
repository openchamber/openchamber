export type MatchSegment = { text: string; matched: boolean };

export type MatchRange = readonly [number, number];

export function matchSegments(text: string, ranges: ReadonlyArray<MatchRange>): MatchSegment[] {
  const segments: MatchSegment[] = [];
  let cursor = 0;
  for (const [rawStart, rawEnd] of ranges) {
    const start = Math.min(Math.max(rawStart, cursor), text.length);
    const end = Math.min(Math.max(rawEnd, start), text.length);
    if (end === start) continue;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), matched: false });
    segments.push({ text: text.slice(start, end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), matched: false });
  return segments;
}

export type MatchHighlightState = { id: string; text: string; ranges: MatchRange[]; typography: "label" | "meta" };

export const matchHighlightStates: MatchHighlightState[] = [
  { id: "match-start", text: "Settings", ranges: [[0, 3]], typography: "label" },
  { id: "match-middle", text: "Open command palette", ranges: [[5, 12]], typography: "label" },
  { id: "match-many", text: "packages/ui/src/components/ui/dialog.tsx", ranges: [[0, 3], [12, 15], [30, 36]], typography: "meta" },
  { id: "match-none", text: "No match here", ranges: [], typography: "meta" },
  { id: "match-all", text: "dialog", ranges: [[0, 6]], typography: "label" },
];
