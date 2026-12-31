import type { DispatchOutcome, DispatchResultMessage } from './message.js';
import type { DispatchEntry, WatchedSession } from './runtime.js';
import type { LeadReportSources } from './team-standing.js';
import type { FollowedTurn } from './turns.js';
export declare function markAssignmentResult(entry: DispatchEntry, message: DispatchResultMessage, outcome: DispatchOutcome, watchReports: LeadReportSources['watchReports']): Promise<void>;
export declare function retireEstimate(entry: DispatchEntry): boolean;
export declare function advanceAfterDelivery(entry: DispatchEntry, cursor: string, completed: boolean): void;
export declare function skipLeftover(entry: DispatchEntry, watched: Extract<WatchedSession, {
    kind: 'ended';
}>, target: FollowedTurn | undefined, lead: boolean | undefined, watchReports: LeadReportSources['watchReports']): boolean;
