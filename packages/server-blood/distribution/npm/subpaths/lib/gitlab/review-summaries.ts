import { binding } from '../../native.js';
import { dismissReview, reconcileReviewDismiss } from './review-dismiss.js';
import { isPlainObject } from './validation.js';
type Api = typeof import('../../../contracts/lib/gitlab/review-summaries.js');
const approvals = binding<(payload: unknown) => Awaited<ReturnType<Api['readReviewSummaries']>>>('forges.approvals');
export const readReviewSummaries: Api['readReviewSummaries'] = async (client, project, number) => {
  let payload;
  try { payload = await client.MergeRequestApprovals.showConfiguration(project.id, { mergerequestIId: number }); }
  catch { return undefined; }
  return approvals(payload);
};
export const toReviewPerson: Api['toReviewPerson'] = value => {
  if (!isPlainObject(value) || typeof value.username !== 'string') return null;
  return { login: value.username, avatarUrl: typeof value.avatar_url === 'string' ? value.avatar_url : undefined };
};
export const gitlabReviewMethods: Api['gitlabReviewMethods'] = client => ({
  dismissReview: payload => dismissReview(client, payload.providerTarget),
  reconcileReviewDismiss: target => reconcileReviewDismiss(client, target),
});
export const reviewField: Api['reviewField'] = reviews => reviews === undefined ? {} : { reviews };
