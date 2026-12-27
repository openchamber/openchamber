import type { SourceControlProviderDescriptor } from './providers/descriptor';
import type { ChangeRequestVoteLabel } from './types';

type ReviewLabels =
  | { model: 'verdict' }
  | { model: 'votes'; labels: ChangeRequestVoteLabel[] };

export const reviewLabelsOf = (
  descriptor: SourceControlProviderDescriptor,
  context: { voteLabels?: ChangeRequestVoteLabel[] } | null | undefined,
): ReviewLabels => (
  descriptor.features.reviewModel === 'votes'
    ? { model: 'votes', labels: context?.voteLabels ?? [] }
    : { model: 'verdict' }
);

export const formatVoteValue = (value: number): string => (value > 0 ? `+${value}` : String(value));
