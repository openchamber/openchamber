import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
type Contract = typeof import('../../../contracts/lib/gitea/review-dismiss.js');
const confirm = binding<(review: unknown, plain: typeof isPlainObject, fallback: null, id: string, flag: boolean) =>
  Awaited<ReturnType<Contract['reconcileReviewDismiss']>>>('git.dismissal');

export const dismissReview: Contract['dismissReview'] = async (client, url, { reviewId, dismissed, message }) => {
  const action = dismissed ? 'dismissals' : 'undismissals';
  await client.post(`${url}/${encodeURIComponent(reviewId)}/${action}`, message === undefined ? {} : { message });
  return {};
};
export const reconcileReviewDismiss: Contract['reconcileReviewDismiss'] = async (client, url, id, flag) =>
  confirm(await client.get(`${url}/${encodeURIComponent(id)}`), isPlainObject, null, id, flag);
