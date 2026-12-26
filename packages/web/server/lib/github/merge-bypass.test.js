import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMergeBypass } from './merge-bypass.js';

const eligible = {
  state: 'OPEN', isDraft: false, headRefOid: 'abc', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED',
  viewerCanMergeAsAdmin: true, isInMergeQueue: false, mergeQueue: null,
};
const run = (name, conclusion, fields = {}) => ({
  __typename: 'CheckRun', databaseId: 1, name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, startedAt: '2026-12-24T10:00:00Z',
  checkSuite: { app: { databaseId: 5 } }, isRequired: true, ...fields,
});
const list = (nodes, hasNextPage = false) => ({ pageInfo: { hasNextPage, endCursor: null }, nodes });
const rules = ({ contexts = [], more = false, baseRef = {}, ...fields } = {}) => ({
  reviewDecision: null, latestOpinionatedReviews: list([]), reviewThreads: list([]),
  baseRef: { refUpdateRule: null, rules: list([]), ...baseRef },
  headCommit: { nodes: [{ commit: { statusCheckRollup: { contexts: list(contexts, more) } } }] },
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
      reviewThreads: list([{ isResolved: true }, { isResolved: false }]),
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
    const baseRef = { rules: list([{ parameters: { __typename: 'PullRequestParameters', requiredApprovingReviewCount: 1, requiredReviewThreadResolution: false } }, { parameters: null }]) };
    expect((await read(eligible, rules({ baseRef }))).holds).toEqual([{ kind: 'review' }]);
    expect((await read(eligible, rules({ baseRef, latestOpinionatedReviews: list([{ state: 'CHANGES_REQUESTED' }]) }))).holds).toEqual([{ kind: 'changes_requested' }]);
    expect((await read(eligible, rules({ baseRef, latestOpinionatedReviews: list([{ state: 'APPROVED' }]) }))).holds).toEqual([{ kind: 'unknown' }]);
  });

  it('says the rule is unknown when the rules cannot be read, and does not call unread checks missing', async () => {
    expect((await read(eligible, new Error('no access'))).holds).toEqual([{ kind: 'unknown' }]);
    const baseRef = { rules: list([{ parameters: { requiredStatusChecks: [{ context: 'deploy' }] } }]) };
    expect((await read(eligible, rules({ baseRef, more: true, contexts: [run('build', 'SUCCESS')] }))).holds).toEqual([{ kind: 'unknown' }]);
  });
});

// Pages like GitHub: 100 items at a time, the cursor counts the items already sent, an empty page has no cursor.
const page = (items, after) => {
  const start = Number(after ?? 0);
  const end = Math.min(start + 100, items.length);
  return { pageInfo: { hasNextPage: end < items.length, endCursor: end > start ? String(end) : null }, nodes: items.slice(start, end) };
};
const paged = ({ checks = [], threads = [], reviews = [], ruleNodes = [], refUpdateRule = null, reviewDecision = 'REVIEW_REQUIRED', failFrom = Infinity, checksGoneFrom = Infinity, onRead = () => {}, pull = {} }) => {
  const asked = [];
  const read = async () => (await readMergeBypass({
    owner: 'acme', repo: 'app', number: 7,
    octokit: { graphql: async (query, variables) => {
      if (!query.includes('MergeBypassHolds')) return { repository: { pullRequest: { ...eligible, ...pull } } };
      asked.push(variables);
      onRead(asked.length);
      if (asked.length >= failFrom) throw new Error('timeout');
      return { repository: { pullRequest: rules({
        reviewDecision,
        latestOpinionatedReviews: page(reviews, variables.reviewsAfter),
        reviewThreads: page(threads, variables.threadsAfter),
        baseRef: { refUpdateRule, rules: page(ruleNodes, variables.rulesAfter) },
        headCommit: { nodes: [{ commit: { statusCheckRollup: asked.length >= checksGoneFrom ? null : { contexts: page(checks, variables.checksAfter) } } }] },
      }) } };
    } },
  })).holds;
  return { asked, read };
};
const passing = (count) => Array.from({ length: count }, (_, i) => run(`check-${i + 1}`, 'SUCCESS'));
const classic = (fields) => ({ requiredApprovingReviewCount: 1, requiredStatusCheckContexts: [], requiresConversationResolution: false, ...fields });
const review = { kind: 'review' };

describe('readMergeBypass with more than one page', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('asks once when everything fits on one page', async () => {
    const { asked, read } = paged({ checks: passing(100), threads: Array(100).fill({ isResolved: true }), refUpdateRule: classic() });
    expect(await read()).toEqual([review]);
    expect(asked).toHaveLength(1);
  });

  it('names a failing required check on the second page', async () => {
    const { asked, read } = paged({ checks: [...passing(100), run('e2e', 'FAILURE')] });
    expect(await read()).toEqual([review, { kind: 'checks', names: ['e2e'] }]);
    expect(asked).toHaveLength(2);
  });

  it('names a required check that never reported once all pages are read', async () => {
    const { read } = paged({ checks: passing(101), refUpdateRule: classic({ requiredStatusCheckContexts: ['check-101', 'deploy'] }) });
    expect(await read()).toEqual([review, { kind: 'checks', names: ['deploy'] }]);
  });

  it('names an unresolved conversation on the second page', async () => {
    const threads = [...Array(100).fill({ isResolved: true }), { isResolved: false }];
    const { read } = paged({ threads, refUpdateRule: classic({ requiresConversationResolution: true }) });
    expect(await read()).toEqual([review, { kind: 'conversations' }]);
  });

  it('counts requested changes on the second page', async () => {
    const reviews = [...Array(100).fill({ state: 'APPROVED' }), { state: 'CHANGES_REQUESTED' }];
    const { read } = paged({ reviews, reviewDecision: null, refUpdateRule: classic() });
    expect(await read()).toEqual([{ kind: 'changes_requested' }]);
  });

  it('applies a rule on the second page', async () => {
    const ruleNodes = [...Array(100).fill({ parameters: null }), { parameters: { requiredStatusChecks: [{ context: 'deploy' }] } }];
    const { read } = paged({ ruleNodes });
    expect(await read()).toEqual([review, { kind: 'checks', names: ['deploy'] }]);
  });

  it('stops after ten pages and says the list is not everything', async () => {
    const whole = paged({ checks: passing(1000), refUpdateRule: classic({ requiredStatusCheckContexts: ['deploy'] }) });
    expect(await whole.read()).toEqual([review, { kind: 'checks', names: ['deploy'] }]);
    expect(whole.asked).toHaveLength(10);

    const over = paged({ checks: [run('e2e', 'FAILURE'), ...passing(1000)], refUpdateRule: classic({ requiredStatusCheckContexts: ['deploy'] }) });
    expect(await over.read()).toEqual([review, { kind: 'checks', names: ['e2e'] }, { kind: 'unknown' }]);
    expect(over.asked).toHaveLength(10);
  });

  it('keeps what it found when a later page fails', async () => {
    const { asked, read } = paged({ checks: [run('e2e', 'FAILURE'), ...passing(100)], failFrom: 2, pull: { mergeStateStatus: 'BEHIND', mergeQueue: { id: 'Q' } } });
    expect(await read()).toEqual([review, { kind: 'checks', names: ['e2e'] }, { kind: 'behind' }, { kind: 'unknown' }, { kind: 'queue' }]);
    expect(asked).toHaveLength(2);
  });

  it('does not show a branch behind its base as the only hold when the rules cannot be read', async () => {
    const { read } = paged({ failFrom: 1, pull: { mergeStateStatus: 'BEHIND' } });
    expect(await read()).toEqual([{ kind: 'behind' }, { kind: 'unknown' }]);
  });

  it('names a conversation opened while the other lists are still being read', async () => {
    const threads = [{ isResolved: true }];
    const onRead = (request) => { if (request === 2) threads.push({ isResolved: false }); };
    const { read } = paged({ checks: passing(101), threads, onRead, refUpdateRule: classic({ requiresConversationResolution: true }) });
    expect(await read()).toEqual([review, { kind: 'conversations' }]);
  });

  it('counts an approval once while a longer list is read', async () => {
    const { asked, read } = paged({ checks: passing(201), reviews: [{ state: 'APPROVED' }], reviewDecision: null, refUpdateRule: classic({ requiredApprovingReviewCount: 2 }) });
    expect(await read()).toEqual([review]);
    expect(asked).toHaveLength(3);
  });

  it('starts no more requests after eight seconds and says the list is not everything', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { asked, read } = paged({ checks: [run('e2e', 'FAILURE'), ...passing(1000)], onRead: () => { now += 3000; } });
    expect(await read()).toEqual([review, { kind: 'checks', names: ['e2e'] }, { kind: 'unknown' }]);
    expect(asked).toHaveLength(3);
  });

  it('stops at once when a list it was reading is gone', async () => {
    const { asked, read } = paged({ checks: passing(201), checksGoneFrom: 2 });
    expect(await read()).toEqual([review, { kind: 'unknown' }]);
    expect(asked).toHaveLength(2);
  });

  it('does not count an approval again when a newer review pushes it to a later page', async () => {
    const reviews = [{ state: 'APPROVED' }];
    const onRead = (request) => { if (request === 2) reviews.unshift({ state: 'CHANGES_REQUESTED' }); };
    const { read } = paged({ checks: passing(101), reviews, onRead, reviewDecision: null, refUpdateRule: classic({ requiredApprovingReviewCount: 2 }) });
    expect(await read()).toEqual([review]);
  });

  it('does not start a finished list again after an empty page', async () => {
    const { asked, read } = paged({ checks: passing(301), threads: Array(150).fill({ isResolved: true }) });
    expect(await read()).toEqual([review]);
    expect(asked).toHaveLength(4);
  });
});
