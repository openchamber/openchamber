import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/context-reviewers.js');

export const contextReviewFields = binding<Contract['contextReviewFields']>('github.contextReviewFields');
