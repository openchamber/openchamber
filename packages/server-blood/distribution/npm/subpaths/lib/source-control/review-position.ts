import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
import type { ReviewDraftContext } from '../../../contracts/lib/source-control/review-position.js';

export type { ReviewDraftContext };
type Contract = typeof import('../../../contracts/lib/source-control/review-position.js');
type Input = Parameters<Contract['reviewCommentPosition']>[0];
type Fail = (msg: string) => never;
export const reviewCommentPosition = binding<Contract['reviewCommentPosition']>('git.position');
const idOf = binding<(input: unknown, fail: Fail) => string>('git.commentId');
const pair = binding<Contract['pairedDiffLine']>('git.diffLine');
export const pairedDiffLine: Contract['pairedDiffLine'] = (patch, side, line) => pair(String(patch ?? ''), side, line);

export function reviewDraftEntries<T extends string | undefined>({ commentText, fail, fileComments = true }: {
  commentText(value: Input[string] | undefined, required: true): T; fail: Fail; fileComments?: boolean;
}) {
  const route = <R>(suffix: string, normalize: (input: Input, context: ReviewDraftContext) => R) => ({
    kind: `change-request-review-${suffix}`,
    normalize: (input: Input, context: ReviewDraftContext) => {
      if (!context.target.number) fail('target number is required');
      return normalize(input, context);
    },
  });
  return {
    '/pr/review/comment': route('comment', (input, context) => {
      if (!context.target.headSha) fail('target head SHA is required');
      const position = reviewCommentPosition(isPlainObject(input) ? input : {}, fail);
      if (!fileComments && !('line' in position)) fail('This host comments on lines only, not on a whole file');
      const body = commentText(input.body, true);
      return { position, body, digest: { ...position, body } };
    }),
    '/pr/review/comment/update': route('comment-update', input => {
      const commentId = idOf(input.commentId, fail);
      const body = commentText(input.body, true);
      return { commentId, body, digest: { commentId, body } };
    }),
    '/pr/review/comment/delete': route('comment-delete', input => {
      const commentId = idOf(input.commentId, fail);
      return { commentId, digest: { commentId } };
    }),
    '/pr/review/discard': route('discard', () => ({ digest: {} })),
  };
}
