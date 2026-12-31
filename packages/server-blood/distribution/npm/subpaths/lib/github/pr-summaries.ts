import { z } from 'zod';
import { binding } from '../../native.js';
import { graphqlAliasesSchema } from './contracts.js';
import { dedupeCheckRuns, summarizeChecks } from './checks-summary.js';

type Contract = typeof import('../../../contracts/lib/github/pr-summaries.js');
export const MAX_SUMMARY_REFS = 100;
const name = z.string().trim().regex(/^[A-Za-z0-9._-]{1,100}$/);
const refs = z.array(z.object({
  owner: name, repo: name, number: z.number().int().positive(), host: z.string().trim().max(255).optional(),
})).max(MAX_SUMMARY_REFS);
const databaseId = z.number().int().nullable();
const nullableText = z.string().nullable();
export const checkContextSchema = z.discriminatedUnion('__typename', [
  z.object({
    __typename: z.literal('CheckRun'), databaseId, name: z.string(), status: z.string(),
    conclusion: nullableText, startedAt: nullableText,
    checkSuite: z.object({ app: z.object({ databaseId }).nullable() }).nullable(),
  }),
  z.object({ __typename: z.literal('StatusContext'), context: z.string(), state: z.string() }),
]);
const activity = (time: string) => z.object({ nodes: z.array(z.object({
  [time]: nullableText, author: z.object({ __typename: z.string(), login: z.string() }).nullable(),
}).nullable()) }).nullish();
const total = z.object({ totalCount: z.number().int() }).nullish();
const item = { number: z.number().int(), title: z.string() };
const rollup = z.object({ contexts: z.object({ nodes: z.array(checkContextSchema) }) }).nullable();
const pullRequest = z.object({
  ...item, state: z.enum(['OPEN', 'CLOSED', 'MERGED']), isDraft: z.boolean(), mergeable: nullableText,
  mergeStateStatus: nullableText, isInMergeQueue: z.boolean().optional(),
  mergeQueueEntry: z.object({ state: z.string(), position: z.number().int().nonnegative() }).nullish(),
  autoMergeRequest: z.object({ enabledAt: z.string(), mergeMethod: z.string() }).nullish(),
  headRefOid: z.string(), headRefName: z.string().optional(), headRepository: z.object({ nameWithOwner: z.string() }).nullish(),
  baseRefName: z.string(), comments: total, reviews: total, recentComments: activity('createdAt'), recentReviews: activity('submittedAt'),
  commits: z.object({ nodes: z.array(z.object({ commit: z.object({ statusCheckRollup: rollup }) })) }),
});
const queueRemoval = z.object({ timelineItems: z.object({ nodes: z.array(z.object({
  id: z.string().min(1), createdAt: z.iso.datetime({ offset: true }), reason: z.string().nullish().catch(undefined),
})).max(1) }) });
const SUMMARY_FIELDS = `
  number
  title
  state
  isDraft
  mergeable
  mergeStateStatus
  isInMergeQueue
  mergeQueueEntry { state position }
  autoMergeRequest { enabledAt mergeMethod }
  headRefOid
  headRefName
  headRepository { nameWithOwner }
  baseRefName
  comments { totalCount }
  reviews { totalCount }
  commits(last: 1) {
    nodes {
      commit {
        statusCheckRollup {
          contexts(first: 100) {
            nodes {
              __typename
              ... on CheckRun {
                databaseId
                name
                status
                conclusion
                startedAt
                checkSuite { app { databaseId } }
              }
              ... on StatusContext {
                context
                state
              }
            }
          }
        }
      }
    }
  }
`;

const QUEUE_REMOVAL_FIELDS = `
  timelineItems(last: 1, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT]) {
    nodes { ... on RemovedFromMergeQueueEvent { id createdAt reason } }
  }
`;

const ACTIVITY_FIELDS = `
  recentComments: comments(last: 10) { nodes { createdAt author { __typename login } } }
  recentReviews: reviews(last: 10) { nodes { submittedAt author { __typename login } } }
`;

const ISSUE_FIELDS = `
  number
  title
  state
  stateReason
`;

const DISCUSSION_FIELDS = `
  number
  title
  closed
  stateReason
  isAnswered
`;

const checks = { dedupeCheckRuns, summarizeChecks };
const protocol = {
  ...checks, graphqlAliasesSchema, pullRequest, queueRemoval,
  path: z.array(z.union([z.string(), z.number()])).catch([]),
  issue: z.object({ ...item, state: z.enum(['OPEN', 'CLOSED']), stateReason: nullableText }),
  discussion: z.object({ ...item, closed: z.boolean(), stateReason: nullableText, isAnswered: z.boolean().nullable() }),
  SUMMARY_FIELDS, ACTIVITY_FIELDS, ISSUE_FIELDS, DISCUSSION_FIELDS, QUEUE_REMOVAL_FIELDS,
};
type With<T, K> = K extends (...args: infer Args) => infer Result ? (wire: T, ...args: Args) => Result : never;
export const parseSummaryRefs = binding<With<typeof refs, Contract['parseSummaryRefs']>>('github.summaryRefs').bind(null, refs);
export const summarizeCheckContexts = binding<With<typeof checks, Contract['summarizeCheckContexts']>>('github.checkContexts').bind(null, checks);
export const unpassedCheckNames = binding<With<typeof checks, Contract['unpassedCheckNames']>>('github.unpassed').bind(null, checks);
export const toDiscussionState = binding<Contract['toDiscussionState']>('github.discussionState');
export const isGraphqlRateLimitError = binding<Contract['isGraphqlRateLimitError']>('github.graphqlLimit');
export const fetchPrSummaries = binding<With<typeof protocol, Contract['fetchPrSummaries']>>('github.summaries').bind(null, protocol);
