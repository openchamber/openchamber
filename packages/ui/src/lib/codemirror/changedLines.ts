type LinePair = { before: number; after: number };
type LineBlock = { beforeFrom: number; beforeTo: number; afterFrom: number; afterTo: number };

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

export const changedLineBlocks = (before: readonly string[], after: readonly string[]): LineBlock[] => {
  const blocks: LineBlock[] = [];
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
      blocks.push({ beforeFrom: start.before, beforeTo: end.before, afterFrom: start.after, afterTo: end.after });
    }
    start = anchor;
  }
  return blocks;
};
