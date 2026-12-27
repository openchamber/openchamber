import type { Entry, Kind, Limit } from './contracts.js';

export const ENOUGH = 8;
export const LEARN_FROM = 200;
const WARN_OF_BUDGET = 0.75;
const WARN_AT = 2;
const STOP_AT = 4;
const SESSION_WARN = 0.95;

const at = (sorted: readonly number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
export const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? at(sorted, 0.5) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

const names = ({ source, kind, area, model }: Kind) => {
  if (!model) return [];
  const wide = `${source}|${kind}|${model}`;
  return area ? [`${wide}|${area}`, wide] : [wide];
};

export const learnLimits = (landed: readonly Entry[]) => {
  const spends = new Map<string, number[]>();
  for (const entry of landed) {
    if (!entry.spent.tokens) continue;
    for (const name of names(entry)) {
      const known = spends.get(name) ?? [];
      if (known.length < LEARN_FROM) known.push(entry.spent.tokens);
      spends.set(name, known);
    }
  }
  const learned = new Map<string, { source: Kind['source']; half: number; high: number; count: number }>();
  return (kind: Kind, budget?: number): Limit | null => {
    if (budget !== undefined) return { warn: budget * WARN_OF_BUDGET, stop: budget, from: 'the budget set for it' };
    const name = names(kind).find((one) => (spends.get(one)?.length ?? 0) >= ENOUGH);
    if (!name) return null;
    let known = learned.get(name);
    if (!known) {
      const sorted = [...spends.get(name) ?? []].sort((a, b) => a - b);
      known = { source: kind.source, half: median(sorted), high: at(sorted, SESSION_WARN), count: sorted.length };
      learned.set(name, known);
    }
    const { half, high, count } = known;
    return kind.source === 'squad'
      ? { warn: half * WARN_AT, stop: half * STOP_AT, from: `${STOP_AT} times the median of ${count} landed items of its kind` }
      : { warn: high, stop: null, from: `more than 19 of 20 of ${count} finished sessions of this model took` };
  };
};
export type LimitOf = ReturnType<typeof learnLimits>;
