import { measureAssignment } from './assignment.js';
import { buildDispatchResultMessage, type DispatchResultMessage } from './message.js';
import { combinedOutcome, lastReplyExcerpt } from './result-text.js';
import type { DispatchEntry } from './runtime.js';
import { turnEndedBy, turnsAfter } from './turns.js';

export function followedMessage(entry: DispatchEntry, title: string, records: unknown[]): DispatchResultMessage {
  const message: DispatchResultMessage = entry.outgoing ?? buildDispatchResultMessage({
    sessionId: entry.sessionId,
    title,
    ...combinedOutcome(turnsAfter(records, entry, entry.targetIdleId), entry, ''),
  });
  if (entry.targetIdleId) {
    if (!message.metadata.assignment) message.metadata.assignment = measureAssignment(records, entry.targetIdleId);
    if (!message.metadata.status) {
      const [turn] = turnEndedBy(records, entry.targetIdleId);
      if (turn) message.metadata.lastReply = lastReplyExcerpt(turn.outcome.text);
    }
  }
  if (entry.remoteOwner && entry.completedAssignment) message.metadata.leftover = true;
  return message;
}
