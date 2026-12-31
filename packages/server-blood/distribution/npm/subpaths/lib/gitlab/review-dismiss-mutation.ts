import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/gitlab/review-dismiss-mutation.js');
type Entry = ReturnType<Contract['reviewDismissEntry']>;
const normalize = binding<(...args: [...Parameters<Entry['normalize']>, (message: string) => Error]) =>
  ReturnType<Entry['normalize']>>('git.withdraw');

export const reviewDismissEntry: Contract['reviewDismissEntry'] = invalid => ({
  kind: 'change-request-review-dismiss',
  normalize: (input, context) => normalize(input, context, invalid),
  perform: (service, _, { providerTarget }) => service.dismissReview({ providerTarget }),
  reconcile: (service, { providerTarget }) => service.reconcileReviewDismiss(providerTarget),
});
export const reviewDismissalEntries: Contract['reviewDismissalEntries'] = (discard, invalid) => ({
  '/pr/review/discard': {
    ...discard,
    perform: (service, _, { providerTarget }) => service.discardReview({ providerTarget }),
    reconcile: () => ({ state: 'outcome-unknown' }),
  },
  '/pr/review/dismiss': reviewDismissEntry(invalid),
});
