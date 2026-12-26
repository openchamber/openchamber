import { idleRecordSchema } from './assignment.js';
import type { DispatchEntry } from './runtime.js';
import { hasUnendedTurn, turnsAfter } from './turns.js';

const isIdleHandover = (entry: DispatchEntry, records: unknown[]) => Boolean(entry.follow) && Boolean(entry.awaitingTurn)
  && !entry.remoteOwner && !entry.asked && !entry.promptedAt && !entry.held && !entry.messageId && !entry.targetIdleId
  && !entry.outgoing && !entry.watching && !entry.waiting && !entry.checkIn && !entry.episode
  && !hasUnendedTurn(records) && turnsAfter(records, entry).length === 0
  && records.some((record) => idleRecordSchema.safeParse(record).success);

export const settleIdleHandovers = (entries: readonly DispatchEntry[], records: unknown[]) => {
  const settled = entries.filter((entry) => isIdleHandover(entry, records));
  for (const entry of settled) delete entry.awaitingTurn;
  return settled.map((entry) => entry.id);
};
