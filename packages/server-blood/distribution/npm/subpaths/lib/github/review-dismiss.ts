import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/review-dismiss.js');

export const normalizeReviewDismiss = binding<Contract['normalizeReviewDismiss']>('github.normalizeReviewDismiss');
export const resolveReviewDismissTarget = binding<Contract['resolveReviewDismissTarget']>('github.resolveReviewDismissTarget');
export const performReviewDismiss = binding<Contract['performReviewDismiss']>('github.performReviewDismiss');
export const reconcileReviewDismiss = binding<Contract['reconcileReviewDismiss']>('github.reconcileReviewDismiss');
