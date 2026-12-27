import { NOTHING, plus, spendText, million, type Entry, type Spend } from './contracts.js';
import { median } from './limits.js';

export interface Costs {
  landed: number;
  dropped: number;
  median: number;
  total: Spend;
  wasted: number;
}

const ownRows = (rows: readonly Entry[]) => {
  const items = new Set(rows.map(({ item }) => item));
  return rows.filter(({ owner }) => !items.has(owner));
};

export const costsOf = (rows: readonly Entry[]): Costs => {
  const landed = rows.filter(({ state }) => state === 'landed');
  const own = ownRows(rows);
  const total = own.reduce((sum, { spent }) => plus(sum, spent), NOTHING);
  const wasted = own.reduce((sum, { state, spent, returned }) => sum + (state === 'dropped' ? spent.tokens : returned.tokens), 0);
  return { landed: landed.length, dropped: rows.length - landed.length, median: median(landed.map(({ spent }) => spent.tokens)), total, wasted: total.tokens ? wasted / total.tokens : 0 };
};

const text = ({ landed, dropped, median: half, total, wasted }: Costs) => [
  `${landed} landed`, ...(landed ? [`median ${million(half)} tokens`] : []), `${spendText(total)} in all`,
  ...(dropped ? [`${dropped} dropped`] : []), ...(wasted >= 0.005 ? [`${Math.round(wasted * 100)}% spent on returned and dropped attempts`] : []),
].join(', ');

export const costLines = (week: readonly Entry[], today: number) => {
  if (!week.length) return [];
  const day = week.filter(({ at }) => at >= today);
  return [`Cost of finished items. Today: ${day.length ? text(costsOf(day)) : 'none finished yet'}. 7 days: ${text(costsOf(week))}. lead.budget splits it by kind and model.`];
};

export const costTable = (week: readonly Entry[]) => {
  const groups = new Map<string, Entry[]>();
  for (const row of week) {
    const name = `${row.source === 'squad' ? `squad task, role ${row.kind}` : 'ownWork session'}${row.area ? `, area ${row.area}` : ''}, ${row.model ?? 'model unknown'}`;
    groups.set(name, [...groups.get(name) ?? [], row]);
  }
  return [...groups].map(([name, rows]) => ({ name, costs: costsOf(rows) })).sort((a, b) => b.costs.total.tokens - a.costs.total.tokens)
    .map(({ name, costs }) => `- ${name}: ${text(costs)}`);
};
