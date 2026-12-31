import { binding } from '../../native.js';
import { mapGiteaReviewerStates } from './mappers.js';
import { dismissReview, reconcileReviewDismiss } from './review-dismiss.js';
type Api = typeof import('../../../contracts/lib/gitea/review-summaries.js');
type Read = Api['readReviewContext'];
type Submitted = { submittedAt: string | null };
const recent = (a: Submitted, b: Submitted) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '');
const context = binding<(...args: [...Parameters<Read>, typeof recent, typeof mapGiteaReviewerStates]) => ReturnType<Read>>('forges.teaReviews');
export const readReviewContext: Read = (reviews, requested, identity, url) =>
  context(reviews, requested, identity, url, recent, mapGiteaReviewerStates);
export const canDismissReviews = binding<Api['canDismissReviews']>('forges.teaDismiss');
export const giteaReviewMethods: Api['giteaReviewMethods'] = (client, path) => ({
  dismissReview: payload => dismissReview(client, path(payload.providerTarget), payload),
  reconcileReviewDismiss: (target, id, dismissed) => reconcileReviewDismiss(client, path(target), id, dismissed),
});
