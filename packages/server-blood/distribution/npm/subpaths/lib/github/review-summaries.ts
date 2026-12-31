import { z } from 'zod';
import { binding } from '../../native.js';
import { contextReviewFields } from './context-reviewers.js';
import { toReviewers, toReviewerStates } from './reviewer-states.js';

const page = z.object({ nodes: z.array(z.unknown()) });
const users = page.extend({ pageInfo: z.object({ hasNextPage: z.boolean() }) });
const protocol = {
  document: `
query ReferenceReviews($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviews(last: 100) { nodes { databaseId author { login avatarUrl } body state createdAt url } }
      latestOpinionatedReviews(first: 100) { pageInfo { hasNextPage } nodes { databaseId author { login avatarUrl } body state createdAt url } }
      latestReviews(first: 100) { pageInfo { hasNextPage } nodes { databaseId author { login avatarUrl } body state createdAt url } }
    }
  }
}`,
  entry: z.object({
    databaseId: z.number().int().nullish(), author: z.object({ login: z.string(), avatarUrl: z.string().nullish() }).nullable(),
    body: z.string(), state: z.string(), createdAt: z.string().nullable(), url: z.string(),
  }),
  response: z.object({ repository: z.object({ pullRequest: z.object({
    reviews: page, latestOpinionatedReviews: users, latestReviews: users,
  }).nullish() }).nullish() }),
};
type Contract = typeof import('../../../contracts/lib/github/review-summaries.js');
type Read = Contract['readReferenceReviews'];
export const readReferenceReviews = binding<(wire: typeof protocol, ...args: Parameters<Read>) => ReturnType<Read>>(
  'github.readReviews',
).bind(null, protocol);
const readers = { readReferenceReviews, contextReviewFields, toReviewers, toReviewerStates };
type Review<K extends keyof Contract> = (deps: typeof readers, ...args: Parameters<Contract[K]>) => ReturnType<Contract[K]>;
export const readReviewContext = binding<Review<'readReviewContext'>>('github.reviewContext').bind(null, readers);
export const readPullReviewSurface = binding<Review<'readPullReviewSurface'>>('github.reviewSurface').bind(null, readers);
