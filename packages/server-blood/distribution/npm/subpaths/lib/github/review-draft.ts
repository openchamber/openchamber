import { z } from 'zod';
import { binding } from '../../native.js';

const author = z.object({ login: z.string(), avatarUrl: z.string().nullish() }).nullish();
const subject = z.enum(['LINE', 'FILE']);
const position = {
  id: z.string(), path: z.string(), line: z.number().int().nullish(), startLine: z.number().int().nullish(),
};
const comment = { id: z.string(), body: z.string(), author };
const thread = z.object({
  ...position, diffSide: z.enum(['LEFT', 'RIGHT']), subjectType: subject,
  isOutdated: z.boolean(), isResolved: z.boolean(), viewerCanReply: z.boolean(),
  viewerCanResolve: z.boolean(), viewerCanUnresolve: z.boolean(),
  comments: z.object({ nodes: z.array(z.object({
    ...comment, state: z.string(), createdAt: z.string(), url: z.string(),
  }).nullable()) }),
});
const draft = z.object({
  id: z.string(), viewerDidAuthor: z.boolean(), body: z.string(),
  comments: z.object({ nodes: z.array(z.object({ ...position, ...comment, subjectType: subject.nullish() }).nullable()) }),
});
const schema = z.object({
  viewerDidAuthor: z.boolean(), headRefOid: z.string(), reviews: z.object({ nodes: z.array(draft.nullable()) }),
  reviewThreads: z.object({
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullish() }), nodes: z.array(thread.nullable()),
  }),
});
const state = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      viewerDidAuthor
      headRefOid
      reviews(states: [PENDING], first: 5) {
  nodes {
    id viewerDidAuthor body
    comments(first: 100) {
      nodes { id body path line startLine subjectType author { login avatarUrl } }
    }
  }
}
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id path line startLine diffSide subjectType
          isOutdated isResolved viewerCanReply viewerCanResolve viewerCanUnresolve
          comments(first: 50) {
            nodes { id state body createdAt url author { login avatarUrl } }
          }
        }
      }
    }
  }
}`;
const pending = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) { reviews(states: [PENDING], first: 5) { nodes { id viewerDidAuthor commit { oid } } } }
  }
}`;

type Contract = typeof import('../../../contracts/lib/github/review-draft.js');
type Query<K extends keyof Contract> = (wire: typeof schema, document: string, ...args: Parameters<Contract[K]>) => ReturnType<Contract[K]>;
export const fetchReviewState = binding<Query<'fetchReviewState'>>('github.reviewState').bind(null, schema, state);
export const readPendingReview = binding<Query<'readPendingReview'>>('github.pendingReview').bind(null, schema, pending);
