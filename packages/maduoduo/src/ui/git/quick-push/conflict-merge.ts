import type { QuickPushConflictFileDetail } from '@maduoduo/shared/quick-push';

export interface ConflictBlockChoice {
  left: boolean;
  right: boolean;
}

export interface ConflictRange {
  start: number;
  end: number;
}

interface ComposedConflictMerge {
  text: string;
  ranges: ConflictRange[];
}

const splitLines = (text: string): string[] => (text.length === 0 ? [] : text.split('\n'));

const appendLines = (target: string[], source: string[]): void => {
  for (let index = 0; index < source.length; index += 1) target.push(source[index]);
};

const buildBlockInsert = (
  detail: QuickPushConflictFileDetail,
  index: number,
  choice: ConflictBlockChoice,
): string[] => {
  const block = detail.blocks[index];
  if (!block) return [];
  const ours = splitLines(block.oursText);
  const theirs = splitLines(block.theirsText);
  if (choice.left && choice.right) {
    const both: string[] = [];
    appendLines(both, ours);
    appendLines(both, theirs);
    return both;
  }
  if (choice.left) return ours;
  if (choice.right) return theirs;
  return splitLines(block.baseText);
};

export const composeConflictMerge = (
  detail: QuickPushConflictFileDetail,
  choices: ConflictBlockChoice[],
): ComposedConflictMerge => {
  const sourceLines = splitLines(detail.previewText);
  const lines: string[] = [];
  const ranges: ConflictRange[] = [];
  let cursor = 0;

  detail.blocks.forEach((block, index) => {
    appendLines(lines, sourceLines.slice(cursor, block.startLine - 1));
    const inserted = buildBlockInsert(detail, index, choices[index] ?? { left: false, right: false });
    const start = lines.length + 1;
    appendLines(lines, inserted);
    ranges.push({ start, end: start + inserted.length - 1 });
    cursor = block.endLine;
  });
  appendLines(lines, sourceLines.slice(cursor));

  return { text: lines.join('\n'), ranges };
};

export const countResolvedConflictBlocks = (choices: ConflictBlockChoice[]): number => (
  choices.filter((choice) => choice.left || choice.right).length
);

export const createConflictChoices = (detail: QuickPushConflictFileDetail): ConflictBlockChoice[] => (
  detail.blocks.map(() => ({ left: false, right: false }))
);

const markerLikeLine = (line: string): boolean => (
  /^<<<<<<<(?:\s|$)/.test(line) || /^>>>>>>>(?:\s|$)/.test(line)
);

const normalizeMergeLine = (line: string): string => line.replace(/\r$/, '').replace(/\s+$/, '');

export const hasUnresolvedConflictMarkers = (
  text: string,
  detail: QuickPushConflictFileDetail,
): boolean => {
  const literalLines = new Set([
    ...splitLines(detail.baseText).map(normalizeMergeLine),
    ...splitLines(detail.oursText).map(normalizeMergeLine),
    ...splitLines(detail.theirsText).map(normalizeMergeLine),
  ]);
  return splitLines(text).some((line) => {
    const normalized = normalizeMergeLine(line);
    return markerLikeLine(normalized) && !literalLines.has(normalized);
  });
};
