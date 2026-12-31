/** `{ part, parts }` of a `<k>/<n>` option; throws for anything else. */
export const parseShard = (shard) => {
  const match = /^(\d+)\/(\d+)$/.exec(shard ?? '');
  const part = Number(match?.[1]);
  const parts = Number(match?.[2]);
  if (!match || part < 1 || part > parts) throw new Error(`--shard takes <k>/<n> with k from 1 to n, got: ${shard}`);
  return { part, parts };
};

/**
 * Splits `items` into `parts` lists of about equal total `weightOf`, each in
 * the original order. Every item lands in exactly one part, and the same input
 * gives the same split on every machine, so each can take its part without
 * asking the others. Heaviest first onto the lightest part.
 */
export const splitByWeight = (items, parts, weightOf = () => 1) => {
  const weighted = items.map((item, index) => ({ index, weight: weightOf(item) }));
  weighted.sort((a, b) => b.weight - a.weight || a.index - b.index);
  const loads = Array.from({ length: parts }, () => ({ total: 0, indexes: [] }));
  for (const { index, weight } of weighted) {
    const lightest = loads.reduce((best, load) => (load.total < best.total ? load : best));
    lightest.total += weight;
    lightest.indexes.push(index);
  }
  return loads.map(({ indexes }) => indexes.sort((a, b) => a - b).map((index) => items[index]));
};
