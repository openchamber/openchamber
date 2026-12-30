import { hasNewAssignment } from './asked.js';
import type { DispatchOutcome, DispatchResultMessage } from './message.js';
import type { DispatchEntry, WatchedSession } from './runtime.js';
import type { LeadReportSources } from './team-standing.js';
import type { FollowedTurn } from './turns.js';

export async function markAssignmentResult(entry: DispatchEntry, message: DispatchResultMessage, outcome: DispatchOutcome,
  watchReports: LeadReportSources['watchReports']) {
  if (entry.remoteOwner || await watchReports?.isLead(entry.parentSessionId)) {
    if (!entry.follow && outcome.state === 'completed') message.metadata.oneShot = true;
    if (entry.completedAssignment) message.metadata.leftover = true;
  }
}

export function retireEstimate(entry: DispatchEntry) {
  if (!entry.interim) return false;
  delete entry.interim;
  delete entry.messageId;
  delete entry.reportId;
  delete entry.outgoing;
  return true;
}

export function advanceAfterDelivery(entry: DispatchEntry, cursor: string, completed: boolean) {
  entry.afterIdleId = cursor;
  if (completed) entry.completedAssignment = true;
  delete entry.awaitingTurn;
  delete entry.messageId;
  delete entry.reportId;
  delete entry.targetIdleId;
  delete entry.held;
  delete entry.outgoing;
  delete entry.silent;
}

export function skipLeftover(entry: DispatchEntry, watched: Extract<WatchedSession, { kind: 'ended' }>,
  target: FollowedTurn | undefined, lead: boolean | undefined, watchReports: LeadReportSources['watchReports']) {
  if (!target || !(entry.completedAssignment || (lead && entry.reportAt && watchReports?.completed(entry.parentSessionId, entry.sessionId)))) return false;
  if (hasNewAssignment(entry, watched.records)) {
    delete entry.completedAssignment;
    delete entry.unreported;
    return false;
  }
  if (!lead) return false;
  if (!watched.archived) {
    entry.afterIdleId = target.idleId;
    entry.completedAssignment = true;
    if (watched.report) entry.reportAt = watched.report.at;
    delete entry.episode;
  }
  return true;
}
