import { z } from 'zod';
import { binding } from '../../native.js';
import { idleRecordSchema } from './assignment.js';
import type * as API from '../../../contracts/lib/dispatch-results/turns.js';
export type { FollowedTurn } from '../../../contracts/lib/dispatch-results/turns.js';

const assistant = z.object({
  type: z.literal('assistant'), content: z.array(z.unknown()).default([]),
  error: z.object({ message: z.string().optional() }).nullish(),
  time: z.object({ created: z.number().finite().nonnegative() }),
});
const id = z.object({ id: z.string() });
const type = z.object({ type: z.string() });
const rows = (items: unknown[]) => items.map(item => ({
  id: id.safeParse(item).data?.id,
  type: type.safeParse(item).data?.type,
  idle: idleRecordSchema.safeParse(item).data,
  assistant: assistant.safeParse(item).data,
}));
type Rows = ReturnType<typeof rows>;
type Cursor = string | null | undefined;
type Query = {
  (records: Rows, action: 'real' | 'latest', cursor: string): string;
  (records: Rows, action: 'open'): boolean;
  (records: Rows, action: 'older', cursors: Cursor[]): boolean;
  (records: Rows, action: 'read', cursor: Cursor, at: number, withText: boolean): ReturnType<typeof API.readDispatchOutcome>;
  (records: Rows, action: 'cut' | 'ended', cursor: string): API.FollowedTurn[];
  (records: Rows, action: 'after', cursor: Cursor, at: number, upTo?: string): API.FollowedTurn[];
};
const query = binding<Query>('dispatch.turns');
export const realIdleId: typeof API.realIdleId = (records, idle) => query(rows(records), 'real', idle);
export const latestIdleId: typeof API.latestIdleId = (records, idle) => query(rows(records), 'latest', idle);
export const hasUnendedTurn: typeof API.hasUnendedTurn = records => query(rows(records), 'open');
export const withOlderRecords: typeof API.withOlderRecords = async (page, limit, cursors, load) => {
  const next = page.cursor?.next;
  if (page.data.length < limit || !next || !query(rows(page.data), 'older', cursors)) return page.data;
  const prior = await load(next);
  return prior && [...page.data, ...prior.data];
};
export const readDispatchOutcome: typeof API.readDispatchOutcome = (records, at, cursor, { withText = false } = {}) =>
  query(rows(records), 'read', cursor, at, withText);
export const cutOffTurn: typeof API.cutOffTurn = (records, idle) => query(rows([
  { type: 'idle', id: 'cut-off', outcome: 'interrupted', time: { created: 0 } }, ...records,
]), 'cut', idle);
export const turnEndedBy: typeof API.turnEndedBy = (records, idle) => query(rows(records), 'ended', idle);
export const turnsAfter: typeof API.turnsAfter = (records, entry, upTo) =>
  query(rows(records), 'after', entry.afterIdleId, entry.dispatchedAt, upTo);
