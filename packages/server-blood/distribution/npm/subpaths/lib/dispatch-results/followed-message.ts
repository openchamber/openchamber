import { buildDispatchResultMessage } from './message.js';
import { combinedOutcome, lastReplyExcerpt } from './result-text.js';
import { measureAssignment } from './assignment.js';
import { turnsAfter, turnEndedBy } from './turns.js';
import type { followedMessage as Follow } from '../../../contracts/lib/dispatch-results/followed-message.js';

export const followedMessage: typeof Follow = (entry, title, records) => {
  const { targetIdleId } = entry;
  const outgoing: ReturnType<typeof Follow> = entry.outgoing ?? buildDispatchResultMessage({
    sessionId: entry.sessionId, title, ...combinedOutcome(turnsAfter(records, entry, targetIdleId), entry, ''),
  });
  const { metadata } = outgoing;
  if (targetIdleId) {
    if (!metadata.assignment) metadata.assignment = measureAssignment(records, targetIdleId);
    if (!metadata.status) {
      const [turn] = turnEndedBy(records, targetIdleId);
      if (turn) metadata.lastReply = lastReplyExcerpt(turn.outcome.text);
    }
  }
  if (entry.remoteOwner && entry.completedAssignment) metadata.leftover = true;
  return outgoing;
};
