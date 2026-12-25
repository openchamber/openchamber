import { z } from 'zod';
import { checkContextSchema, unpassedCheckNames } from './pr-summaries.js';
import type { PullRequestQuery } from './contracts.js';

export type MergeBypassHold =
  | { kind: 'review' | 'changes_requested' | 'conversations' | 'behind' | 'queue' | 'unknown' }
  | { kind: 'checks'; names: string[] };

export interface MergeBypass { headSha: string; holds: MergeBypassHold[] }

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

const eligibilitySchema = z.object({
  repository: z.object({
    pullRequest: z.object({
      state: z.string(),
      isDraft: z.boolean(),
      headRefOid: z.string().min(1),
      mergeable: z.string(),
      mergeStateStatus: z.string(),
      viewerCanMergeAsAdmin: z.boolean(),
      isInMergeQueue: z.boolean(),
      mergeQueue: z.object({ id: z.string() }).nullable(),
    }).nullable(),
  }).nullable(),
});

const HOLDS_QUERY = `
query MergeBypassHolds($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewDecision
      latestOpinionatedReviews(first: 100, writersOnly: true) {
        pageInfo { hasNextPage }
        nodes { state }
      }
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes { isResolved }
      }
      baseRef {
        refUpdateRule { requiredApprovingReviewCount requiredStatusCheckContexts requiresConversationResolution }
        rules(first: 100) {
          pageInfo { hasNextPage }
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

const pageInfoSchema = z.object({ hasNextPage: z.boolean() }).optional();

const holdsSchema = z.object({
  repository: z.object({
    pullRequest: z.object({
      reviewDecision: z.string().nullable(),
      latestOpinionatedReviews: z.object({
        pageInfo: pageInfoSchema,
        nodes: z.array(z.object({ state: z.string() })),
      }).nullable(),
      reviewThreads: z.object({
        pageInfo: pageInfoSchema,
        nodes: z.array(z.object({ isResolved: z.boolean() })),
      }),
      baseRef: z.object({
        refUpdateRule: z.object({
          requiredApprovingReviewCount: z.number().nullable(),
          requiredStatusCheckContexts: z.array(z.string().nullable()).nullable(),
          requiresConversationResolution: z.boolean(),
        }).nullable(),
        rules: z.object({
          pageInfo: pageInfoSchema,
          nodes: z.array(z.object({
            parameters: z.object({
              requiredApprovingReviewCount: z.number().optional(),
              requiredReviewThreadResolution: z.boolean().optional(),
              requiredStatusChecks: z.array(z.object({ context: z.string() })).optional(),
            }).nullable(),
          })),
        }).nullable(),
      }).nullable(),
      headCommit: z.object({
        nodes: z.array(z.object({
          commit: z.object({
            statusCheckRollup: z.object({
              contexts: z.object({
                pageInfo: z.object({ hasNextPage: z.boolean() }),
                nodes: z.array(z.intersection(checkContextSchema, z.object({ isRequired: z.boolean() }))),
              }),
            }).nullable(),
          }),
        })),
      }),
    }),
  }),
});

type HoldsPull = z.infer<typeof holdsSchema>['repository']['pullRequest'];

function reviewHold(pull: HoldsPull, requiredApprovals: number): MergeBypassHold | null {
  if (pull.reviewDecision === 'CHANGES_REQUESTED') return { kind: 'changes_requested' };
  if (pull.reviewDecision === 'REVIEW_REQUIRED') return { kind: 'review' };
  if (pull.reviewDecision !== null || requiredApprovals === 0) return null;
  const reviews = pull.latestOpinionatedReviews?.nodes ?? [];
  if (reviews.some((review) => review.state === 'CHANGES_REQUESTED')) return { kind: 'changes_requested' };
  return reviews.filter((review) => review.state === 'APPROVED').length < requiredApprovals ? { kind: 'review' } : null;
}

function checksHold(pull: HoldsPull, requiredNames: string[]): MergeBypassHold | null {
  const contexts = pull.headCommit.nodes[0]?.commit.statusCheckRollup?.contexts;
  const reported = contexts?.nodes ?? [];
  const names = new Set(unpassedCheckNames(reported.filter((context) => context.isRequired)));
  if (!contexts?.pageInfo.hasNextPage) {
    const present = new Set(reported.map((context) => (context.__typename === 'CheckRun' ? context.name : context.context)));
    for (const name of requiredNames) if (!present.has(name)) names.add(name);
  }
  return names.size > 0 ? { kind: 'checks', names: [...names] } : null;
}

function ruleHolds(pull: HoldsPull): MergeBypassHold[] {
  const classic = pull.baseRef?.refUpdateRule;
  const rules = (pull.baseRef?.rules?.nodes ?? []).flatMap((rule) => rule.parameters ?? []);
  const requiredApprovals = Math.max(classic?.requiredApprovingReviewCount ?? 0, ...rules.map((rule) => rule.requiredApprovingReviewCount ?? 0));
  const requiredChecks = [
    ...(classic?.requiredStatusCheckContexts ?? []).flatMap((name) => name ?? []),
    ...rules.flatMap((rule) => (rule.requiredStatusChecks ?? []).map((check) => check.context)),
  ];
  const resolvesThreads = classic?.requiresConversationResolution === true || rules.some((rule) => rule.requiredReviewThreadResolution === true);
  const holds = [reviewHold(pull, requiredApprovals), checksHold(pull, requiredChecks)].flatMap((hold) => hold ?? []);
  if (resolvesThreads && pull.reviewThreads.nodes.some((thread) => !thread.isResolved)) holds.push({ kind: 'conversations' });
  const incomplete =
    pull.latestOpinionatedReviews?.pageInfo?.hasNextPage === true ||
    (resolvesThreads && pull.reviewThreads.pageInfo?.hasNextPage === true) ||
    pull.baseRef?.rules?.pageInfo?.hasNextPage === true ||
    pull.headCommit.nodes[0]?.commit.statusCheckRollup?.contexts?.pageInfo.hasNextPage === true;
  if (incomplete) holds.push({ kind: 'unknown' });
  return holds;
}

const readRuleHolds = async (query: Omit<PullRequestQuery, 'octokit'>, octokit: PullRequestQuery['octokit']) => {
  try {
    return ruleHolds(holdsSchema.parse(await octokit.graphql(HOLDS_QUERY, query)).repository.pullRequest);
  } catch {
    return [];
  }
};

export async function readMergeBypass({ octokit, ...query }: PullRequestQuery): Promise<MergeBypass | null> {
  const pull = eligibilitySchema.parse(await octokit.graphql(ELIGIBILITY_QUERY, query)).repository?.pullRequest;
  const heldByRules = pull?.mergeStateStatus === 'BLOCKED' || pull?.mergeStateStatus === 'BEHIND';
  if (!pull || !pull.viewerCanMergeAsAdmin || pull.state !== 'OPEN' || pull.isDraft || pull.isInMergeQueue
    || pull.mergeable !== 'MERGEABLE' || !['BLOCKED', 'BEHIND', 'UNSTABLE', 'HAS_HOOKS', 'CLEAN'].includes(pull.mergeStateStatus)
    || (!heldByRules && pull.mergeQueue === null)) return null;
  const holds = heldByRules ? await readRuleHolds(query, octokit) : [];
  if (pull.mergeStateStatus === 'BEHIND') holds.push({ kind: 'behind' });
  if (heldByRules && holds.length === 0) holds.push({ kind: 'unknown' });
  if (pull.mergeQueue !== null) holds.push({ kind: 'queue' });
  return { headSha: pull.headRefOid, holds };
}
