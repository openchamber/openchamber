import { binding } from '../../native.js';
import { loadAssistContext } from '../session-assist/context.js';
import { HISTORY_LIMITS } from './defaults.js';
import type * as API from '../../../contracts/lib/routing/history.js';
export type { HistoryEntry, LastAnswer, RoutingHistory, RoutingHistoryOptions } from '../../../contracts/lib/routing/history.js';

export const excerptHead = binding<typeof API.excerptHead>('routing.head');
export const excerptHeadTail = binding<typeof API.excerptHeadTail>('routing.ends');
const turns = binding<typeof API.turnsToHistory>('routing.turns');
const answeredBy = binding<(last: unknown) => API.LastAnswer | null>('routing.answer');
export const turnsToHistory: typeof API.turnsToHistory = (rows, limits = HISTORY_LIMITS) => turns(rows, limits);
export const loadRoutingHistory: typeof API.loadRoutingHistory = async ({ readPage, signal }) => {
  const context = await loadAssistContext({ readPage, signal });
  return { history: context ? turnsToHistory(context.turns) : [], lastAnswer: answeredBy(context?.last) };
};
