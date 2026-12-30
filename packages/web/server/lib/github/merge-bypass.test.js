import { describe, expect, it } from 'vitest';
import { readMergeBypass } from './merge-bypass.js';

const eligible = {
  state: 'OPEN', isDraft: false, headRefOid: 'abc', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED',
  viewerCanMergeAsAdmin: true, isInMergeQueue: false, mergeQueue: null,
};
const run = (name, conclusion, fields = {}) => ({
  __typename: 'CheckRun', databaseId: 1, name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, startedAt: '2026-12-24T10:00:00Z',
  checkSuite: { app: { databaseId: 5 } }, isRequired: true, ...fields,
});
const rules = ({ contexts = [], more = false, baseRef = {}, reviewsMore = false, threadsMore = false, ...fields } = {}) => ({
  reviewDecision: null,
  latestOpinionatedReviews: { pageInfo: { hasNextPage: reviewsMore }, nodes: [] },
  reviewThreads: { pageInfo: { hasNextPage: threadsMore }, nodes: [] },
  baseRef: { refUpdateRule: null, rules: { pageInfo: { hasNextPage: false }, nodes: [] }, ...baseRef },
  headCommit: { nodes: [{ commit: { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: more }, nodes: contexts } } } }] },
  ...fields,
});
const read = (pull, holds = rules()) => readMergeBypass({
  owner: 'acme', repo: 'app', number: 7,
  octokit: { graphql: async (query) => {
    const answer = query.includes('MergeBypassHolds') ? holds : pull;
    if (answer instanceof Error) throw answer;
    return { repository: { pullRequest: answer } };
  } },
});

describe('readMergeBypass', () => {
  it.each([
    ['a viewer GitHub does not let bypass', { viewerCanMergeAsAdmin: false }],
    ['a draft', { isDraft: true }],
    ['a closed pull request', { state: 'CLOSED' }],
    ['conflicts', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }],
    ['a state GitHub has not worked out', { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }],
    ['a pull request that merges normally', { mergeStateStatus: 'CLEAN' }],
    ['a failing check no rule requires', { mergeStateStatus: 'UNSTABLE' }],
    ['a pull request already in the queue', { isInMergeQueue: true, mergeQueue: { id: 'Q' } }],
  ])('offers nothing for %s', async (_name, fields) => {
    expect(await read({ ...eligible, ...fields })).toBeNull();
  });

  it('fails instead of guessing when GitHub does not answer the permission', async () => {
    await expect(read({ ...eligible, viewerCanMergeAsAdmin: undefined })).rejects.toThrow();
    await expect(read(new Error('timeout'))).rejects.toThrow('timeout');
  });

  it('names a queue that would take a pull request ready to merge', async () => {
    expect(await read({ ...eligible, mergeStateStatus: 'CLEAN', mergeQueue: { id: 'Q' } })).toEqual({ headSha: 'abc', holds: [{ kind: 'queue' }] });
  });

  it('names what classic protection still waits for', async () => {
    const holds = rules({
      reviewDecision: 'REVIEW_REQUIRED',
      reviewThreads: { nodes: [{ isResolved: true }, { isResolved: false }] },
      contexts: [
        run('build', 'FAILURE'), run('build', 'SUCCESS', { databaseId: 2, startedAt: '2026-12-24T11:00:00Z' }),
        run('test', null), run('lint', 'FAILURE', { isRequired: false }),
      ],
      baseRef: { refUpdateRule: { requiredApprovingReviewCount: 1, requiredStatusCheckContexts: ['build', 'test', 'deploy'], requiresConversationResolution: true } },
    });
    expect((await read({ ...eligible, mergeStateStatus: 'BEHIND' }, holds)).holds).toEqual([
      { kind: 'review' }, { kind: 'checks', names: ['test', 'deploy'] }, { kind: 'conversations' }, { kind: 'behind' },
    ]);
  });

  it('counts approvals itself when a ruleset leaves the review decision empty', async () => {
    const baseRef = { rules: { nodes: [{ parameters: { __typename: 'PullRequestParameters', requiredApprovingReviewCount: 1, requiredReviewThreadResolution: false } }, { parameters: null }] } };
    expect((await read(eligible, rules({ baseRef }))).holds).toEqual([{ kind: 'review' }]);
    expect((await read(eligible, rules({ baseRef, latestOpinionatedReviews: { nodes: [{ state: 'CHANGES_REQUESTED' }] } }))).holds).toEqual([{ kind: 'changes_requested' }]);
    expect((await read(eligible, rules({ baseRef, latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] } }))).holds).toEqual([{ kind: 'unknown' }]);
  });

  it('says the rule is unknown when the rules cannot be read, and does not call unread checks missing', async () => {
    expect((await read(eligible, new Error('no access'))).holds).toEqual([{ kind: 'unknown' }]);
    const baseRef = { rules: { nodes: [{ parameters: { requiredStatusChecks: [{ context: 'deploy' }] } }] } };
    expect((await read(eligible, rules({ baseRef, more: true, contexts: [run('build', 'SUCCESS')] }))).holds).toEqual([{ kind: 'unknown' }]);
  });

  it('adds an unknown hold when a connection has more entries, even beside known holds', async () => {
    const rulePage = { pageInfo: { hasNextPage: true }, nodes: [{ parameters: { __typename: 'PullRequestParameters', requiredApprovingReviewCount: 1, requiredReviewThreadResolution: false } }] };
    expect((await read(eligible, rules({ baseRef: { rules: rulePage } }))).holds).toEqual([{ kind: 'review' }, { kind: 'unknown' }]);

    const baseRef = { refUpdateRule: { requiredApprovingReviewCount: 1, requiredStatusCheckContexts: null, requiresConversationResolution: true } };
    const threads = rules({
      reviewDecision: 'REVIEW_REQUIRED',
      reviewThreads: { pageInfo: { hasNextPage: true }, nodes: [{ isResolved: false }] },
      baseRef,
    });
    expect((await read(eligible, threads)).holds).toEqual([{ kind: 'review' }, { kind: 'conversations' }, { kind: 'unknown' }]);

    const checks = rules({
      more: true,
      contexts: [run('build', 'FAILURE')],
      baseRef: { refUpdateRule: { requiredApprovingReviewCount: 0, requiredStatusCheckContexts: ['build'], requiresConversationResolution: false } },
    });
    expect((await read(eligible, checks)).holds).toEqual([{ kind: 'checks', names: ['build'] }, { kind: 'unknown' }]);

    const reviews = rules({
      reviewsMore: true,
      baseRef: { rules: { nodes: [{ parameters: { requiredApprovingReviewCount: 1, requiredReviewThreadResolution: false } }] } },
    });
    expect((await read(eligible, reviews)).holds).toEqual([{ kind: 'review' }, { kind: 'unknown' }]);
  });

  it('ignores more review threads when no rule requires resolving them', async () => {
    const threads = rules({
      reviewDecision: 'REVIEW_REQUIRED',
      threadsMore: true,
      baseRef: { refUpdateRule: { requiredApprovingReviewCount: 1, requiredStatusCheckContexts: null, requiresConversationResolution: false } },
    });
    expect((await read(eligible, threads)).holds).toEqual([{ kind: 'review' }]);
  });
});
