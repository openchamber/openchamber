import { z } from 'zod';
import { binding } from '../../native.js';
import { checkContextSchema, unpassedCheckNames } from './pr-summaries.js';

const ELIGIBILITY_QUERY = `
query MergeBypass($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      state
      isDraft
      headRefOid
      mergeable
      mergeStateStatus
      viewerCanMergeAsAdmin
      isInMergeQueue
      mergeQueue { id }
    }
  }
}
`;
const HOLDS_QUERY = `
query MergeBypassHolds($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewDecision
      latestOpinionatedReviews(first: 100, writersOnly: true) { nodes { state } }
      reviewThreads(first: 100) { nodes { isResolved } }
      baseRef {
        refUpdateRule { requiredApprovingReviewCount requiredStatusCheckContexts requiresConversationResolution }
        rules(first: 100) {
          nodes {
            parameters {
              __typename
              ... on PullRequestParameters { requiredApprovingReviewCount requiredReviewThreadResolution }
              ... on RequiredStatusChecksParameters { requiredStatusChecks { context } }
            }
          }
        }
      }
      headCommit: commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                pageInfo { hasNextPage }
                nodes {
                  __typename
                  ... on CheckRun { databaseId name status conclusion startedAt checkSuite { app { databaseId } } isRequired(pullRequestNumber: $number) }
                  ... on StatusContext { context state isRequired(pullRequestNumber: $number) }
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

const eligible = z.object({ repository: z.object({ pullRequest: z.object({
  state: z.string(), isDraft: z.boolean(), headRefOid: z.string().min(1), mergeable: z.string(), mergeStateStatus: z.string(),
  viewerCanMergeAsAdmin: z.boolean(), isInMergeQueue: z.boolean(), mergeQueue: z.object({ id: z.string() }).nullable(),
}).nullable() }).nullable() });
const connection = <T extends z.ZodType>(entry: T) => z.object({ nodes: z.array(entry) });
const rule = z.object({
  requiredApprovingReviewCount: z.number().optional(), requiredReviewThreadResolution: z.boolean().optional(),
  requiredStatusChecks: z.array(z.object({ context: z.string() })).optional(),
});
const classic = z.object({
  requiredApprovingReviewCount: z.number().nullable(), requiredStatusCheckContexts: z.array(z.string().nullable()).nullable(),
  requiresConversationResolution: z.boolean(),
});
const contexts = z.object({
  pageInfo: z.object({ hasNextPage: z.boolean() }),
  nodes: z.array(z.intersection(checkContextSchema, z.object({ isRequired: z.boolean() }))),
});
const commit = z.object({ statusCheckRollup: z.object({ contexts }).nullable() });
const rules = z.object({ repository: z.object({ pullRequest: z.object({
  reviewDecision: z.string().nullable(), latestOpinionatedReviews: connection(z.object({ state: z.string() })).nullable(),
  reviewThreads: connection(z.object({ isResolved: z.boolean() })), headCommit: connection(z.object({ commit })),
  baseRef: z.object({ refUpdateRule: classic.nullable(), rules: connection(z.object({ parameters: rule.nullable() })).nullable() }).nullable(),
}) }) });
const protocol = { eligible, rules, unpassedCheckNames, ELIGIBILITY_QUERY, HOLDS_QUERY };
type Read = typeof import('../../../contracts/lib/github/merge-bypass.js').readMergeBypass;
const read = binding<(wire: typeof protocol, client: Parameters<Read>[0]['octokit'], fields: Omit<Parameters<Read>[0], 'octokit'>) => ReturnType<Read>>('github.bypass');
export const readMergeBypass: Read = async ({ octokit, ...fields }) => read(protocol, octokit, fields);
