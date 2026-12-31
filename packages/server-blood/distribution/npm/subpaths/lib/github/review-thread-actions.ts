import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/review-thread-actions.js');

export const readReviewThread = binding<Contract['readReviewThread']>('github.readReviewThread');
export const replyToReviewThread = binding<Contract['replyToReviewThread']>('github.replyToReviewThread');
export const setReviewThreadResolved = binding<Contract['setReviewThreadResolved']>('github.setReviewThreadResolved');
