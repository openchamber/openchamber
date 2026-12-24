import type { hideWhitespaceChanges } from "@/lib/diff/hideWhitespaceChanges";

export type FileDiffMetadata = Parameters<typeof hideWhitespaceChanges>[0];

type Hunk = FileDiffMetadata["hunks"][number];

export const DIFF_CONTEXT_LINES = 3;
export const SEPARATOR_HEIGHT = 24;
// A diff the viewer computes from two file texts keeps React's context: Pierre's parseDiffFromFile
// calls jsdiff's createTwoFilesPatch without options, whose default context is 4 lines. A patch
// (git's -U3) keeps the context it was read with, DIFF_CONTEXT_LINES.
export const FILE_DIFF_CONTEXT_LINES = 4;

type Op = "equal" | "delete" | "insert";

export const splitLines = (text: string): string[] => {
  if (text.length === 0) return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

const editScript = (before: readonly string[], after: readonly string[]): Op[] => {
  const n = before.length;
  const m = after.length;
  const max = n + m;
  const offset = max + 1;
  const frontier = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = n === 0 && m === 0;
  for (let depth = 0; depth <= max && !found; depth += 1) {
    trace.push(frontier.slice());
    for (let diagonal = -depth; diagonal <= depth; diagonal += 2) {
      const down = diagonal === -depth || (diagonal !== depth && (frontier[offset + diagonal - 1] ?? 0) < (frontier[offset + diagonal + 1] ?? 0));
      let x = down ? (frontier[offset + diagonal + 1] ?? 0) : (frontier[offset + diagonal - 1] ?? 0) + 1;
      let y = x - diagonal;
      while (x < n && y < m && before[x] === after[y]) {
        x += 1;
        y += 1;
      }
      frontier[offset + diagonal] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  trace.push(frontier.slice());
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let depth = trace.length - 2; depth >= 0 && (x > 0 || y > 0); depth -= 1) {
    const previous = trace[depth];
    if (!previous) break;
    const diagonal = x - y;
    const down = diagonal === -depth || (diagonal !== depth && (previous[offset + diagonal - 1] ?? 0) < (previous[offset + diagonal + 1] ?? 0));
    const previousDiagonal = down ? diagonal + 1 : diagonal - 1;
    const previousX = previous[offset + previousDiagonal] ?? 0;
    const previousY = previousX - previousDiagonal;
    while (x > previousX && y > previousY) {
      ops.push("equal");
      x -= 1;
      y -= 1;
    }
    if (depth > 0) {
      ops.push(down ? "insert" : "delete");
      if (down) y -= 1;
      else x -= 1;
    }
  }
  while (x > 0 && y > 0) {
    ops.push("equal");
    x -= 1;
    y -= 1;
  }
  return ops.reverse();
};

type Block = { type: "context"; lines: number } | { type: "change"; deletions: number; additions: number };

const blocksOf = (ops: readonly Op[]): Block[] => {
  const blocks: Block[] = [];
  for (const op of ops) {
    const last = blocks[blocks.length - 1];
    if (op === "equal") {
      if (last?.type === "context") last.lines += 1;
      else blocks.push({ type: "context", lines: 1 });
    } else {
      const change = last?.type === "change" ? last : { type: "change" as const, deletions: 0, additions: 0 };
      if (change !== last) blocks.push(change);
      if (op === "delete") change.deletions += 1;
      else change.additions += 1;
    }
  }
  return blocks;
};

export const diffFiles = (name: string, original: string, modified: string): FileDiffMetadata => {
  const deletionLines = splitLines(original);
  const additionLines = splitLines(modified);
  const blocks = blocksOf(editScript(deletionLines, additionLines));
  const hunks: Hunk[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  let current: Hunk | null = null;
  let consumedNew = 0;
  const close = () => {
    if (!current) return;
    hunks.push(current);
    consumedNew = current.additionLineIndex + current.additionCount;
    current = null;
  };
  blocks.forEach((block, index) => {
    if (block.type === "context") {
      const last = index === blocks.length - 1;
      if (current) {
        const keep = last ? Math.min(block.lines, FILE_DIFF_CONTEXT_LINES) : block.lines <= FILE_DIFF_CONTEXT_LINES * 2 ? block.lines : FILE_DIFF_CONTEXT_LINES;
        current.hunkContent.push({ type: "context", lines: keep, additionLineIndex: newIndex, deletionLineIndex: oldIndex });
        current.additionCount += keep;
        current.deletionCount += keep;
        if (keep < block.lines || last) close();
      }
      oldIndex += block.lines;
      newIndex += block.lines;
      return;
    }
    if (!current) {
      const previous = blocks[index - 1];
      const lead = previous?.type === "context" ? Math.min(previous.lines, FILE_DIFF_CONTEXT_LINES) : 0;
      const startNew = newIndex - lead;
      const startOld = oldIndex - lead;
      current = {
        collapsedBefore: startNew - consumedNew,
        additionStart: startNew + 1,
        additionCount: lead,
        additionLines: 0,
        additionLineIndex: startNew,
        deletionStart: startOld + 1,
        deletionCount: lead,
        deletionLines: 0,
        deletionLineIndex: startOld,
        hunkContent: lead > 0 ? [{ type: "context", lines: lead, additionLineIndex: startNew, deletionLineIndex: startOld }] : [],
        splitLineStart: 0,
        splitLineCount: 0,
        unifiedLineStart: 0,
        unifiedLineCount: 0,
        noEOFCRDeletions: false,
        noEOFCRAdditions: false,
      };
    }
    current.hunkContent.push({ type: "change", deletions: block.deletions, deletionLineIndex: oldIndex, additions: block.additions, additionLineIndex: newIndex });
    current.deletionCount += block.deletions;
    current.deletionLines += block.deletions;
    current.additionCount += block.additions;
    current.additionLines += block.additions;
    oldIndex += block.deletions;
    newIndex += block.additions;
  });
  close();
  let unified = 0;
  let split = 0;
  for (const hunk of hunks) {
    hunk.hunkSpecs = `@@ -${hunk.deletionStart},${hunk.deletionCount} +${hunk.additionStart},${hunk.additionCount} @@`;
    hunk.unifiedLineStart = unified;
    hunk.splitLineStart = split;
    hunk.unifiedLineCount = hunk.hunkContent.reduce((total, part) => total + (part.type === "context" ? part.lines : part.deletions + part.additions), 0);
    hunk.splitLineCount = hunk.hunkContent.reduce((total, part) => total + (part.type === "context" ? part.lines : Math.max(part.deletions, part.additions)), 0);
    unified += hunk.unifiedLineCount;
    split += hunk.splitLineCount;
  }
  return {
    name,
    type: "change",
    hunks,
    splitLineCount: split,
    unifiedLineCount: unified,
    isPartial: false,
    deletionLines,
    additionLines,
    deletionCharacterCount: deletionLines.reduce((total, line) => total + line.length, 0),
    additionCharacterCount: additionLines.reduce((total, line) => total + line.length, 0),
  };
};

export type DiffSide = "deletions" | "additions";

export type ViewSide = "old" | "new";

export type ViewChange = { index: number; oldStart: number; oldLines: number; newStart: number; newLines: number };

export type ViewBounds = { index: number; bounds: { origin: { y: number }; size: { height: number } } };

export const DIFF_LINE_HEIGHT = 24;
export const DIFF_TOUCH_FONT_SIZE = 14;
export const EXPANSION_LINES = 20;
const LARGE_CONTENT_CHARS = 500_000;

const stripBreak = (line: string) => (line.endsWith("\n") ? line.slice(0, -1) : line);

const sideText = (lines: readonly string[], endsWithoutBreak: boolean): string => {
  if (lines.length === 0) return "";
  return lines.map(stripBreak).join("\n") + (endsWithoutBreak ? "" : "\n");
};

export const isLargeContent = (original: string, modified: string, fileDiff: FileDiffMetadata | undefined): boolean => {
  const length = (lines: readonly string[]) => lines.reduce((total, line) => total + line.length, 0);
  return (fileDiff ? Math.max(length(fileDiff.deletionLines), length(fileDiff.additionLines)) : Math.max(original.length, modified.length)) > LARGE_CONTENT_CHARS;
};

export const trailingLines = (diff: FileDiffMetadata): number => {
  if (diff.isPartial || diff.additionLines.length === 0 || diff.deletionLines.length === 0) return 0;
  const last = diff.hunks[diff.hunks.length - 1];
  if (!last) return 0;
  return Math.max(0, diff.additionLines.length - (last.additionLineIndex + last.additionCount));
};

export const diffPatch = (diff: FileDiffMetadata): string => {
  const out: string[] = [];
  for (const hunk of diff.hunks) {
    out.push(`@@ -${hunk.deletionStart},${hunk.deletionCount} +${hunk.additionStart},${hunk.additionCount} @@`);
    let lastOld = -1;
    let lastNew = -1;
    for (const part of hunk.hunkContent) {
      if (part.type === "context") {
        for (let k = 0; k < part.lines; k += 1) {
          out.push(` ${stripBreak(diff.additionLines[part.additionLineIndex + k] ?? diff.deletionLines[part.deletionLineIndex + k] ?? "")}`);
          lastOld = out.length - 1;
          lastNew = out.length - 1;
        }
        continue;
      }
      for (let k = 0; k < part.deletions; k += 1) {
        out.push(`-${stripBreak(diff.deletionLines[part.deletionLineIndex + k] ?? "")}`);
        lastOld = out.length - 1;
      }
      for (let k = 0; k < part.additions; k += 1) {
        out.push(`+${stripBreak(diff.additionLines[part.additionLineIndex + k] ?? "")}`);
        lastNew = out.length - 1;
      }
    }
    const ends = new Set([hunk.noEOFCRDeletions ? lastOld : -1, hunk.noEOFCRAdditions ? lastNew : -1]);
    for (const at of [...ends].filter((value) => value >= 0).sort((a, b) => b - a)) out.splice(at + 1, 0, "\\ No newline at end of file");
  }
  return `${out.join("\n")}\n`;
};

export type DiffViewSource =
  | { kind: "texts"; oldValue: string; newValue: string; ignoreWhitespace: boolean; expandAll: boolean }
  | { kind: "patch"; patch: string; diff: FileDiffMetadata };

export const diffViewSource = (original: string, modified: string, fileDiff: FileDiffMetadata | undefined, ignoreWhitespace = false): DiffViewSource => {
  if (!fileDiff) return { kind: "texts", oldValue: original, newValue: modified, ignoreWhitespace, expandAll: false };
  if (fileDiff.isPartial) return { kind: "patch", patch: diffPatch(fileDiff), diff: fileDiff };
  const last = fileDiff.hunks[fileDiff.hunks.length - 1];
  const hidden = trailingLines(fileDiff) > 0 || fileDiff.hunks.some((hunk) => hunk.collapsedBefore > 0);
  return {
    kind: "texts",
    oldValue: sideText(fileDiff.deletionLines, last?.noEOFCRDeletions === true),
    newValue: sideText(fileDiff.additionLines, last?.noEOFCRAdditions === true),
    ignoreWhitespace,
    expandAll: fileDiff.hunks.length > 0 && !hidden,
  };
};

export const sameSource = (left: DiffViewSource, right: DiffViewSource): boolean => {
  if (left.kind === "patch") return right.kind === "patch" && left.patch === right.patch && left.diff.type === right.diff.type;
  return right.kind === "texts" && left.oldValue === right.oldValue && left.newValue === right.newValue
    && left.ignoreWhitespace === right.ignoreWhitespace && left.expandAll === right.expandAll;
};

export const estimatedHeight = (diff: FileDiffMetadata | undefined, split: boolean, lineHeight: number): number => {
  if (!diff) return lineHeight;
  const rows = diff.hunks.reduce((total, hunk) => total + hunk.hunkContent.reduce(
    (sum, part) => sum + (part.type === "context" ? part.lines : split ? Math.max(part.deletions, part.additions) : part.deletions + part.additions),
    0,
  ), 0);
  const separators = diff.hunks.filter((hunk) => hunk.collapsedBefore > 0).length;
  return Math.max(1, rows) * lineHeight + separators * Math.max(SEPARATOR_HEIGHT, lineHeight);
};

export const isUnchanged = (source: DiffViewSource): boolean =>
  source.kind === "texts" ? source.oldValue === source.newValue : source.diff.hunks.length === 0;

export const isOneSided = (source: DiffViewSource): boolean =>
  source.kind === "texts" ? (source.oldValue === "") !== (source.newValue === "") : source.diff.type === "new" || source.diff.type === "deleted";

export const gutterDigits = (source: DiffViewSource) => {
  const last = source.kind === "texts"
    ? Math.max(splitLines(source.oldValue).length, splitLines(source.newValue).length)
    : Math.max(0, ...source.diff.hunks.flatMap((hunk) => [hunk.deletionStart + hunk.deletionCount - 1, hunk.additionStart + hunk.additionCount - 1]));
  return { digits: Math.max(2, String(last + 1).length), column: Math.max(4, String(last).length) };
};

const hunkStart = (hunk: Hunk, side: DiffSide) => (side === "deletions" ? hunk.deletionStart : hunk.additionStart);
const hunkCount = (hunk: Hunk, side: DiffSide) => (side === "deletions" ? hunk.deletionCount : hunk.additionCount);

export const viewSide = (side: DiffSide): ViewSide => (side === "deletions" ? "old" : "new");

export type FileLines = { start: number; end: number; side?: DiffSide };

export type ViewLines = { side: ViewSide; start: number; end: number };

export type LineMap = {
  indexOf: (side: DiffSide, lineNumber: number) => number | null;
  numberOf: (side: DiffSide, index: number) => number;
};

export const lineMap = (source: DiffViewSource): LineMap => {
  if (source.kind === "texts") {
    const counts = { deletions: splitLines(source.oldValue).length, additions: splitLines(source.newValue).length };
    return {
      indexOf: (side, lineNumber) => (lineNumber >= 1 && lineNumber <= counts[side] ? lineNumber - 1 : null),
      numberOf: (_side, index) => index + 1,
    };
  }
  const { hunks } = source.diff;
  const walk = <T>(side: DiffSide, visit: (hunk: Hunk, offset: number) => T | undefined): T | undefined => {
    let offset = 0;
    for (const hunk of hunks) {
      const found = visit(hunk, offset);
      if (found !== undefined) return found;
      offset += hunkCount(hunk, side);
    }
    return undefined;
  };
  return {
    indexOf: (side, lineNumber) => walk(side, (hunk, offset) => {
      const within = lineNumber - hunkStart(hunk, side);
      return within >= 0 && within < hunkCount(hunk, side) ? offset + within : undefined;
    }) ?? null,
    numberOf: (side, index) => walk(side, (hunk, offset) => (index >= offset && index < offset + hunkCount(hunk, side) ? hunkStart(hunk, side) + index - offset : undefined)) ?? index + 1,
  };
};

export const fileLines = (range: ViewLines, map: LineMap): FileLines & { side: DiffSide } => {
  const side: DiffSide = range.side === "old" ? "deletions" : "additions";
  return { start: map.numberOf(side, range.start), end: map.numberOf(side, range.end), side };
};

export const viewLines = (range: FileLines | null, map: LineMap): ViewLines | null => {
  if (!range) return null;
  const side = range.side ?? "additions";
  const start = map.indexOf(side, Math.min(range.start, range.end));
  const end = map.indexOf(side, Math.max(range.start, range.end));
  return start === null || end === null ? null : { side: viewSide(side), start, end };
};

export const lineAnnotations = (
  items: readonly { id: string; side: DiffSide; lineNumber: number }[],
  map: LineMap,
): { id: string; side: ViewSide; line: number }[] => items.flatMap(({ id, side, lineNumber }) => {
  const line = map.indexOf(side, lineNumber);
  return line === null ? [] : [{ id, side: viewSide(side), line }];
});

const changeStart = (change: ViewChange, side: DiffSide) => (side === "deletions" ? change.oldStart : change.newStart);
const changeCount = (change: ViewChange, side: DiffSide) => (side === "deletions" ? change.oldLines : change.newLines);

type Span = readonly [number, number];

const changeSpan = (change: ViewChange, side: DiffSide, map: LineMap): Span | null => {
  const count = changeCount(change, side);
  if (count === 0) return null;
  const start = changeStart(change, side);
  return [map.numberOf(side, start), map.numberOf(side, start + count - 1)];
};

const SIDES: readonly DiffSide[] = ["deletions", "additions"];

export type HunkAnchor = { index: number; side: DiffSide; lineNumber: number; span: Record<DiffSide, Span> };

const overlapsAnchor = (change: ViewChange, anchor: HunkAnchor, map: LineMap) => SIDES.some((side) => {
  const span = changeSpan(change, side, map);
  return span !== null && span[0] <= anchor.span[side][1] && span[1] >= anchor.span[side][0];
});

export const hunkActionChanges = (anchors: readonly HunkAnchor[], changes: readonly ViewChange[], map: LineMap): ReadonlyMap<number, number> => {
  const placed = new Map<number, number>();
  for (const anchor of anchors) {
    const candidates = changes.filter((change) => overlapsAnchor(change, anchor, map));
    const holder = candidates.find((change) => {
      const span = changeSpan(change, anchor.side, map);
      return span !== null && anchor.lineNumber >= span[0] && anchor.lineNumber <= span[1];
    }) ?? candidates[candidates.length - 1];
    if (holder) placed.set(holder.index, anchor.index);
  }
  return placed;
};

export const hoveredAnchor = (
  anchors: readonly HunkAnchor[],
  changes: readonly ViewChange[],
  bounds: readonly ViewBounds[],
  map: LineMap,
  y: number,
  lineHeight: number,
): number | null => {
  for (const anchor of anchors) {
    const boxes = changes
      .filter((change) => overlapsAnchor(change, anchor, map))
      .flatMap((change) => bounds.find((entry) => entry.index === change.index) ?? []);
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    if (!first || !last) continue;
    const side: DiffSide = anchor.side;
    const held = changes.filter((change) => overlapsAnchor(change, anchor, map));
    const spans = held.flatMap((change) => changeSpan(change, side, map) ?? []);
    const before = spans.length > 0 ? Math.max(0, Math.min(...spans) - anchor.span[side][0]) : 0;
    const after = spans.length > 0 ? Math.max(0, anchor.span[side][1] - Math.max(...spans)) : 0;
    const top = first.bounds.origin.y - before * lineHeight;
    const bottom = last.bounds.origin.y + last.bounds.size.height + after * lineHeight;
    if (y >= top && y < bottom) return anchor.index;
  }
  return null;
};

export type ContextExpansion =
  | { gap: "before-hunk"; additionStart: number; direction: "up" | "down" | "both" }
  | { gap: "after-last-hunk" };

export type ViewExpansion = { gap: number; directions: readonly ("up" | "down")[] };

export const appliedExpansion = (request: ContextExpansion, changes: readonly ViewChange[]): ViewExpansion | null => {
  if (request.gap === "after-last-hunk") return { gap: changes.length, directions: ["down"] };
  const gap = changes.findIndex((change) => change.newStart + 1 >= request.additionStart);
  if (gap < 0) return null;
  return { gap, directions: request.direction === "both" ? ["up", "down"] : [request.direction === "down" ? "up" : "down"] };
};

export const unmodifiedLines = (count: number): string => `${count} unmodified line${count === 1 ? "" : "s"}`;

export const trailingExpandLine = (diff: FileDiffMetadata): { old: number; new: number } | null => {
  if (diff.type === "new" || diff.type === "deleted") return null;
  const hunk = diff.hunks[diff.hunks.length - 1];
  const last = hunk?.hunkContent[hunk.hunkContent.length - 1];
  if (!hunk || last?.type !== "context" || last.lines < DIFF_CONTEXT_LINES) return null;
  if (hunk.noEOFCRAdditions || hunk.noEOFCRDeletions) return null;
  const total = (count: "deletionCount" | "additionCount") => diff.hunks.reduce((sum, entry) => sum + entry[count], 0);
  return { old: total("deletionCount") - 1, new: total("additionCount") - 1 };
};
