import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/reviewer-states.js');

export const toReviewers = binding<Contract['toReviewers']>('github.toReviewers');
export const toReviewerStates = binding<Contract['toReviewerStates']>('github.toReviewerStates');
