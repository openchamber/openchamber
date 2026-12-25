import { ChangeSet, type Text } from '@codemirror/state';

type Replacement = { from: number; to: number; insert: string };
type LinePair = { before: number; after: number };

const trimmed = (current: string, next: string, offset = 0): Replacement => {
  const shorter = Math.min(current.length, next.length);
  let start = 0;
  while (start < shorter && current.charCodeAt(start) === next.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < shorter - start && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end += 1;
  return { from: offset + start, to: offset + current.length - end, insert: next.slice(start, next.length - end) };
};

const lineIfUnique = (lines: readonly string[]): Map<string, number | null> => {
  const found = new Map<string, number | null>();
  lines.forEach((line, index) => found.set(line, found.has(line) ? null : index));
  return found;
};

const longestInOrder = (pairs: readonly LinePair[]): LinePair[] => {
  const tails: number[] = [];
  const previous: number[] = [];
  pairs.forEach(({ after }, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[tails[middle]].after < after) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1] : -1;
    tails[low] = index;
  });
  const ordered: LinePair[] = [];
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]) ordered.push(pairs[index]);
  return ordered.reverse();
};

const sharedUniqueLines = (before: readonly string[], after: readonly string[]): LinePair[] => {
  const inBefore = lineIfUnique(before);
  const inAfter = lineIfUnique(after);
  const pairs: LinePair[] = [];
  for (const [line, index] of inBefore) {
    const match = inAfter.get(line);
    if (index !== null && match !== undefined && match !== null) pairs.push({ before: index, after: match });
  }
  return longestInOrder(pairs.sort((a, b) => a.before - b.before));
};

const lineReplacements = (current: string, next: string): Replacement[] => {
  const before = current.split('\n');
  const after = next.split('\n');
  const offsets = [0];
  for (const line of before) offsets.push(offsets[offsets.length - 1] + line.length + 1);
  const replacements: Replacement[] = [];
  let start: LinePair = { before: 0, after: 0 };
  for (const anchor of [...sharedUniqueLines(before, after), { before: before.length, after: after.length }]) {
    const end = { ...anchor };
    while (start.before < end.before && start.after < end.after && before[start.before] === after[start.after]) {
      start = { before: start.before + 1, after: start.after + 1 };
    }
    while (end.before > start.before && end.after > start.after && before[end.before - 1] === after[end.after - 1]) {
      end.before -= 1;
      end.after -= 1;
    }
    if (end.before > start.before || end.after > start.after) {
      const removed = before.slice(start.before, end.before).map((line) => `${line}\n`).join('');
      const added = after.slice(start.after, end.after).map((line) => `${line}\n`).join('');
      const change = trimmed(removed, added, offsets[start.before]);
      replacements.push(change.to <= current.length
        ? change
        : { from: change.from - 1, to: change.to - 1, insert: change.insert && `\n${change.insert.slice(0, -1)}` });
    }
    start = anchor;
  }
  return replacements;
};

export const changesToText = (doc: Text, next: string): ChangeSet => {
  const current = doc.toString();
  const replacements = lineReplacements(current, next);
  if (replacements.every(({ from }) => from >= 0)) {
    const byLine = ChangeSet.of(replacements, doc.length);
    if (byLine.apply(doc).toString() === next) return byLine;
  }
  return ChangeSet.of(trimmed(current, next), doc.length);
};
