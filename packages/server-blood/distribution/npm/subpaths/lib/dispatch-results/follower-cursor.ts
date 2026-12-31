import { binding } from '../../native.js';
import { hasNewAssignment } from './asked.js';
import type * as API from '../../../contracts/lib/dispatch-results/follower-cursor.js';

export const retireEstimate = binding<typeof API.retireEstimate>('dispatch.retire');
export const advanceAfterDelivery = binding<typeof API.advanceAfterDelivery>('dispatch.advance');
const skip = binding<(...args: [...Parameters<typeof API.skipLeftover>, typeof hasNewAssignment]) => boolean>('dispatch.leftover');
export const skipLeftover: typeof API.skipLeftover = (entry, watched, target, lead, watchReports) =>
  skip(entry, watched, target, lead, watchReports, hasNewAssignment);
export const markAssignmentResult: typeof API.markAssignmentResult = async (entry, message, outcome, reports) => {
  if (!entry.remoteOwner && !await reports?.isLead(entry.parentSessionId)) return;
  if (!entry.follow && outcome.state === 'completed') message.metadata.oneShot = true;
  if (entry.completedAssignment) message.metadata.leftover = true;
};
