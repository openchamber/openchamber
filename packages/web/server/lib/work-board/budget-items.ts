import { minus, spendText, type Entry } from '../budgets/contracts.js';
import type { BudgetView } from '../budgets/runtime.js';
import type { BoardItem } from './contracts.js';

const SETTLING_MS = 2 * 60_000;

const stoppedWhy = ({ limit, report, ...spent }: NonNullable<Entry['stopped']>) =>
  `stopped at its budget: spent ${spendText(spent)} of ${spendText({ tokens: limit, cost: 0 })}${report ? `. Last report: ${report}` : ''}`;

const holds = (item: BoardItem, at: number) => item.state === 'stopped' || item.state === 'needs decision'
  || (item.state === 'working' && (item.since ?? 0) < at + SETTLING_MS);

const sessionItem = (item: BoardItem, entry: Entry): BoardItem => {
  const { base, stopped, state } = entry;
  const raw = item.tokens === null ? undefined : { tokens: item.tokens, cost: item.cost ?? 0 };
  const spent = raw && base ? minus(raw, base) : raw;
  const own = { ...item, raw, tokens: spent?.tokens ?? item.tokens, cost: item.cost === null ? null : spent?.cost ?? item.cost };
  return stopped && state !== 'landed' && holds(item, stopped.at)
    ? { ...own, state: 'needs decision', stuck: false, since: stopped.at, resultAt: stopped.at, why: stoppedWhy(stopped), cause: { code: 'budgetStopped', count: stopped.tokens, of: stopped.limit }, said: stopped.report, settledBy: 'session.send with budget', overBudget: true } : own;
};

export const budgetItems = (items: readonly BoardItem[], { sessions, limits, held }: BudgetView): BoardItem[] => items.map((given) => {
  const entry = given.kind === 'session' ? sessions.get(given.id) : undefined;
  const item = entry ? sessionItem(given, entry) : given;
  const limit = limits.get(item.id);
  const waits = held && item.kind === 'task' && item.state === 'ready' && item.attempts === 0;
  return { ...item, ...(limit !== undefined && { limit }), ...(waits && { why: 'the daily cap of its project is used up, it starts after midnight', cause: { code: 'capReached' as const }, said: null, free: false }) };
});
