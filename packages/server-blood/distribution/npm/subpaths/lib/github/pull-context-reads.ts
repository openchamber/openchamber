import { binding } from '../../native.js';
import { readReviewContext } from './review-summaries.js';
import { mapComment, mapFile, mapReviewComment, requireGitHubComment, requireGitHubPullFile, requireGitHubReviewComment } from './mappers.js';

const readers = { readReviewContext, mapComment, mapFile, mapReviewComment, requireGitHubComment, requireGitHubPullFile, requireGitHubReviewComment };
type Read = typeof import('../../../contracts/lib/github/pull-context-reads.js').readPullContextParts;
export const readPullContextParts: Read = binding<(deps: typeof readers) => Read>('github.pullContext')(readers);
