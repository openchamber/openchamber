import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
type Contract = typeof import('../../../contracts/lib/gitlab/review-dismiss.js');
const unknown = { state: 'outcome-unknown' };
const confirm = binding<(result: unknown, plain: typeof isPlainObject, fallback: typeof unknown) =>
  Awaited<ReturnType<Contract['reconcileReviewDismiss']>>>('git.dismissal');

export const reconcileReviewDismiss: Contract['reconcileReviewDismiss'] = async (client, { projectId, number }) => {
  let result;
  try { result = await client.MergeRequestApprovals.showConfiguration(projectId, { mergerequestIId: number }); }
  catch { return unknown; }
  return confirm(result, isPlainObject, unknown);
};
export const dismissReview: Contract['dismissReview'] = async (client, target) => {
  await client.MergeRequestApprovals.unapprove(target.projectId, target.number);
  if ((await reconcileReviewDismiss(client, target)).state !== 'succeeded') {
    throw new Error('GitLab did not confirm that the approval was withdrawn');
  }
  return {};
};
