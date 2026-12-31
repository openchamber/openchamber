import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/github/${name}.js`)));
const checks = await load('checks-summary');
const early = { name: 'lint', app: { slug: 'ci' }, id: 2, started_at: '2024-01-02', conclusion: 'success' };
const later = { ...early, id: 1, started_at: '2024-01-03', status: 'in_progress' };
const newest = { ...later, id: 3 };
const runs = checks.dedupeCheckRuns([later, null, early, newest, undefined]);
assert.equal(runs[0], newest);
assert.equal(runs[1], undefined);
assert.equal(checks.summarizeCheckRead(null, []), null);
assert.equal(checks.summarizeCheckRead([early], null).state, 'unknown');
const summary = checks.summarizeChecks([...runs, early, { status: 'queued' }], [{ state: 'error' }, { state: 'pending' }]);
assert.equal(summary.state, 'failure');
assert.equal(summary.pending, 4);

const cache = (await load('context-cache')).createContextCache();
const { begin, read, store, invalidate } = cache;
assert(Object.isFrozen(cache));
const data = { fetchedAt: Date.now() };
const epoch = begin();
for (let i = 0; i <= 50; i++) store(String(i), { host: i % 2, owner: 'o' }, data, false, epoch);
assert.equal(read('0', false), null);
assert.equal(read('1', false), data);
assert.equal(read('1', true), null);
invalidate({ host: 1 });
store('1', {}, data, true, epoch);
assert.equal(read('1', false), null);
assert.equal(read('2', false), data);
store('2', {}, { fetchedAt: Date.now() - 30001 }, true, begin());
assert.equal(read('2', false), null);

const contracts = await load('contracts');
const proto = Object.create({ key: { inner: data } });
assert.equal(contracts.hasProperty(proto, 'key'), true);
assert.equal(contracts.gqlPath(proto, 'key', 'inner'), data);
assert.equal(contracts.referenceNodeAt({ a1: { discussion: data } }, 1, 'discussion'), data);
assert.equal(contracts.isDiscoveryText(new String('x')), false);
assert.equal(contracts.isCacheIdentity(new String('x')), true);
assert.deepEqual(contracts.graphqlAliasesSchema.parse(null), {});
assert.throws(() => contracts.requireField(null, 'test'), /GitHub mutation field test is missing/);
assert.throws(() => contracts.retainedEntry([], 0), /Missing reference search entry/);
const links = await load('reference-links');
const repo = { owner: 'Owner', repo: 'repo', directory: 'one', source: 'origin', renamedFrom: { owner: 'old', repo: 'repo' } };
const repos = [repo];
assert.equal(links.parseReferenceLookup('#20', repos).repos, repos);
assert.equal(links.parseReferenceLookup('www.github.com/old/REPO/pull/42#top', repos).repos[0], repo);
assert.equal(links.parseReferenceLink('https://github.com/x/y/discussions/3', 'github.com', 'item'), null);
assert.equal(links.parseReferenceLink('https://other.example/x/y/pull/1', 'github.com'), null);
assert.equal(contracts.referenceDirectory(repos, { sourceRepo: repo }, links.repoKey), 'one');
const select = (await load('repo/requested-repository')).selectRequestedRepository;
assert.equal(select({}, repos, repo.renamedFrom), repo);
const request = { owner: 'owner', repo: 'Repo' };
assert.equal(select({}, repos, request), request);

const reviewers = await load('reviewer-states');
const requestedReviewer = { __typename: 'User', login: 'eve' };
const requests = [{ requestedReviewer }, { requestedReviewer: null }];
const reviews = [{ author: { login: 'tom' }, state: 'COMMENTED', createdAt: '2024-01-02' },
  { author: { login: 'tom', avatarUrl: 'avatar' }, state: 'APPROVED', createdAt: '2024-01-01' }];
const states = reviewers.toReviewerStates(reviews, requests);
assert.equal(states[0].state, 'approved');
assert.equal(states[1].state, 'pending');
const reviewData = reviews.map(r => ({ ...r, state: r.state.toLowerCase(), submittedAt: r.createdAt }));
const fields = (await load('context-reviewers')).contextReviewFields(reviewData, [requestedReviewer], { provider: 'github', instance: 'github.com' });
assert.equal(fields.reviews, reviewData);
assert.equal(fields.reviewers[0], fields.reviewerStates[1].user);

const errors = await load('mutation-errors');
const failure = new Error('test');
assert.equal(errors.providerRejection(failure), failure);
assert.equal(errors.graphqlRejection({ errors: [{ message: 'oops' }] }).status, 422);
const refused = errors.providerRejection({ status: 501, response: { status: 409, data: { errors: [{ message: 'conflict' }] } } });
assert(refused instanceof Error);
assert.equal(refused.message, 'conflict');
assert.equal(refused.code, 'SOURCE_CONTROL_MUTATION_REJECTED');
const calls = [];
const rateLimit = {
  isGitHubRateLimitError(error) { assert.equal(this, rateLimit); return error === failure; },
  noteGitHubRateLimit(error, host) { assert.equal(error, failure); calls.push(host); },
};
const pause = (await load('host-pause')).createHostPause(async () => ({ summaries: { isGraphqlRateLimitError: () => false }, rateLimit }), err => err === refused, () => data);
assert.equal(await pause('example.org', async () => repo), repo);
await assert.rejects(pause(null, () => { throw failure; }), err => err === data);
await assert.rejects(pause('example.org', async () => { throw refused; }), err => err === refused);
assert.deepEqual(calls, ['github.com']);
const { readAssignablePeople } = await load('people');
const issues = { listAssignees(query) {
  assert.equal(this, issues);
  calls.push(query);
  return { data: query.page === 1 ? Array(100).fill(null) : [{ login: 'a', avatar_url: 'one' }, { login: 'b' }] };
} };
const people = await readAssignablePeople({ rest: { issues } }, repo, true);
assert.equal(people.length, 2);
issues.listAssignees = () => ({ data: {} });
await assert.rejects(readAssignablePeople({ rest: { issues } }, repo, false), { code: 'MALFORMED_PROVIDER_RESPONSE' });
issues.listAssignees = () => { throw failure; };
await assert.rejects(readAssignablePeople({ rest: { issues } }, repo, false), err => err === failure);
const kinds = await load('record-kinds');
assert.equal(kinds.operationOf(kinds.recordKind('review')), 'review');
assert.equal(kinds.recordKind('issue-comment'), 'issue-comment');
const search = await load('search-qualifiers');
assert(search.searchTextNamesState('test is:merged'));
assert(search.USER_PEOPLE_QUALIFIERS.test('author:me'));
const routes = (await load('mutation-routes')).ROUTE_OPERATIONS;
const detail = await load('detail-query');
console.log(JSON.stringify({ summary, states, fields, people, calls, routes, detail, reviewers: reviewers.toReviewers(requests) }));

const thread = await load('review-thread-actions');
const dismiss = await load('review-dismiss');
const project = { owner: 'Owner', name: 'Repo' };
const target = { number: 42, project };
const requestsSent = [];
const threadData = { node: { __typename: 'PullRequestReviewThread', isResolved: false,
  pullRequest: { number: 42, repository: { owner: { login: 'owner' }, name: 'repo' } } } };
const pulls = {
  getReview(query) {
    assert.equal(this, pulls);
    requestsSent.push(query);
    return { data: { id: 21, state: 'DISMISSED' } };
  },
  dismissReview(query) { requestsSent.push(query); },
};
const octokit = {
  rest: { pulls },
  graphql(query, variables) {
    assert.equal(this, octokit);
    requestsSent.push({ query, variables });
    if (variables.id) throw { data: threadData, errors: [] };
    if (variables.body) return Promise.resolve({ addPullRequestReviewThreadReply: { comment: { id: 'one' } } });
    return { resolveReviewThread: { thread: { isResolved: true } } };
  },
};
assert.deepEqual(await thread.readReviewThread(octokit, 'T', project, 42, errors.mutationError), { isResolved: false });
await assert.rejects(thread.readReviewThread(octokit, 'T', project, 43, errors.mutationError), { status: 409 });
await thread.replyToReviewThread(octokit, 'T', 'hello', errors.graphqlRejection);
await thread.setReviewThreadResolved(octokit, 'T', true, errors.graphqlRejection);
await assert.rejects(thread.setReviewThreadResolved(octokit, 'T', false, errors.graphqlRejection), { code: 'MALFORMED_PROVIDER_RESPONSE' });
octokit.graphql = async () => { throw failure; };
await assert.rejects(thread.replyToReviewThread(octokit, 'T', 'hello', err => { assert.equal(err, failure); return refused; }), err => err === refused);
const normalized = dismiss.normalizeReviewDismiss({ reviewId: ' 21 ', message: 'Hi' }, fields => fields, { commentMaxLength: 2 }, errors.mutationError);
normalized.input.reviewId = 99;
const digest = normalized.digest(target);
assert.equal(digest.target, target);
assert.equal(digest.reviewId, 21);
assert.throws(() => dismiss.normalizeReviewDismiss({ reviewId: 21, message: '👋' }, String, { commentMaxLength: 1 }, errors.mutationError), /body is too long/);
assert.equal((await dismiss.resolveReviewDismissTarget(octokit, project, target, 21, errors.mutationError)).target, target);
await dismiss.performReviewDismiss(octokit, project, 42, 21, 'Hi');
assert.equal((await dismiss.reconcileReviewDismiss(octokit, project, 42, 21)).state, 'succeeded');
pulls.getReview = () => Promise.reject({ response: { status: 404 } });
await assert.rejects(dismiss.resolveReviewDismissTarget(octokit, project, target, 21, errors.mutationError), { status: 409 });
console.log(JSON.stringify({ requestsSent, digest }));

const labels = await load('mutations-labels');
const add = ['fix'];
const remove = ['missing', 'error'];
const changes = labels.normalizeLabels({ add, remove }, 10, value => value, (names, key, limit) => {
  assert.equal(limit, 10);
  assert.equal(names, key === 'add' ? add : remove);
  return names;
}, errors.mutationError);
assert.equal(changes.digest(target).remove, remove);
assert.equal(labels.labelChangeOf(changes.input).add, add);
assert.equal(labels.labelsMatch(add, changes.input, assert.fail), true);
assert.deepEqual(labels.changeFromSet(['a', 'b'], ['b', 'c']), { add: ['c'], remove: ['a'] });
const writes = [];
issues.listLabelsOnIssue = async query => { writes.push(query); return { data: [{ name: 'fix' }] }; };
issues.addLabels = async query => { writes.push(query); assert.equal(query.labels, add); return { data: [] }; };
issues.removeLabel = query => { writes.push(query); throw query.name === 'missing' ? { status: 404 } : failure; };
const client = { rest: { issues } };
assert.deepEqual(await labels.issueLabelNames(client, project, 42), add);
const rejected = async operation => operation();
await assert.rejects(labels.writeIssueLabels(client, project, 42, changes.input, rejected), err => err.cause === failure);
await assert.rejects(labels.writeIssueLabels(client, project, 42, { addLabels: [], removeLabels: remove }, rejected), err => err === failure);
assert.equal(writes.length, 6);
console.log(JSON.stringify(writes));

const items = await load('mutations-items');
const assignees = ['lee'];
const assignment = items.normalizeAssignees({ assignees }, { reviewersMax: 3 }, value => value, (names, key, max) => {
  assert.equal(key, 'assignees');
  assert.equal(max, 3);
  return names;
});
assert.equal(assignment.digest(target).assignees, assignees);
const closed = { state: 'closed', reason: 'duplicate' };
const close = items.normalizeStateOperation('issue-state', closed, value => value, errors.mutationError);
assert.equal(close.digest(target).target, target);
assert.throws(() => items.normalizeStateOperation('state', closed, String, errors.mutationError), /reason is invalid/);
const unknown = {};
const stateResult = { state: 'closed' };
const result = { data: { state: 'closed', state_reason: 'duplicate', assignees: [{ login: 'lee' }] } };
issues.get = issues.update = function(query) { assert.equal(this, issues); writes.push(query); return result; };
const deps = {
  rejected,
  invalidProviderPayload: message => new Error(message),
  unknownOutcome: () => unknown,
  definiteFailure: code => code,
  sameNames(left, right) { assert.equal(this, deps); assert.equal(right, assignees); return left[0] === right[0]; },
  async setState(op, state) { assert.equal(state, 'closed'); assert.equal(await op(), result); return stateResult; },
};
await items.performAssignees(client, project, target, assignment.input, deps);
assert.equal((await items.reconcileAssignees(client, target, assignment.input, deps)).state, 'succeeded');
assert.equal(await items.performIssueState(client, project, target, close.input, deps), stateResult);
assert.deepEqual(await items.reconcileIssueState(client, target, close.input, deps), { state: 'succeeded', result: stateResult });
result.data.state_reason = 'completed';
await assert.rejects(items.performIssueState(client, project, target, close.input, deps), /unexpected close reason/);
assert.equal(await items.reconcileIssueState(client, target, close.input, deps), unknown);
assert.equal(await items.reconcileIssueState(client, target, { state: 'open' }, deps), 'SOURCE_CONTROL_MUTATION_NOT_APPLIED');
console.log(JSON.stringify(writes.slice(6)));

const branch = await load('mutations-change-request');
const expectedHeadSha = 'a'.repeat(40);
const branchDeps = {
  ...deps,
  isProviderString: value => typeof value === 'string',
  requireMutationPullRequest(value, message, original) { assert.equal(original, octokit); return value; },
  sameProject: (a, b) => a === b,
  pullTargetProject: () => project,
  targetMatches: (expected, pull) => expected.base === pull.base.ref,
  graphqlWrite(original, document, variables) { assert.equal(original, octokit); writes.push({ document, variables }); },
};
const norm = sha => branch.normalizeChangeRequestWrite('rebase', { expectedHeadSha: sha }, { target }, value => value, errors.mutationError, String, branchDeps.isProviderString);
assert.throws(() => norm(expectedHeadSha.toUpperCase()), /expectedHeadSha is invalid/);
const rebase = norm(expectedHeadSha);
assert.equal(rebase.digest(target).target, target);
pulls.update = query => { writes.push(query); return { data: { base: { ref: 'main' } } }; };
pulls.updateBranch = query => { writes.push(query); };
pulls.get = query => { writes.push(query); return { data: {} }; };
await branch.performChangeRequestWrite('base', octokit, project, target, { base: 'main' }, branchDeps);
await assert.rejects(branch.performChangeRequestWrite('base', octokit, project, target, { base: 'other' }, branchDeps), /unexpected base/);
await branch.performChangeRequestWrite('rebase', octokit, project, target, rebase.input, branchDeps, { pullRequestId: 'p' });
await branch.performChangeRequestWrite('update-branch', octokit, project, target, rebase.input, branchDeps);
assert.equal(await branch.reconcileUpdateBranch(octokit, target, branchDeps), unknown);
console.log(JSON.stringify(writes.slice(-5)));

const classic = await load('classic-merge-rules');
const stack = await load('pull-stack');
const documents = [];
const pullQuery = { owner: 'owner', repo: 'repo', number: 42, octokit };
octokit.graphql = function(query, variables) {
  assert.equal(this, octokit);
  documents.push({ query, variables });
  if (query.includes('mergeQueue')) throw { errors: [{ message: "Field 'mergeQueue' doesn't exist on type 'PullRequest'" }] };
  return { repository: { pullRequest: { mergeStateStatus: 'BLOCKED', viewerCanMergeAsAdmin: true } } };
};
assert.equal(await classic.readClassicMergeRules(pullQuery), 'would-bypass');
assert.equal(documents.length, 2);
octokit.graphql = () => Promise.reject(failure);
assert.equal(await classic.readClassicMergeRules(pullQuery), 'unknown');
await assert.rejects(stack.fetchPullStack(pullQuery), err => err === failure);
const layer = (position, state) => ({ position, pullRequest: { number: position, title: 'PR', url: 'https://example.invalid', state, isDraft: false, headRefName: 'head' } });
octokit.graphql = async (query, variables) => {
  documents.push({ query, variables });
  const nodes = [layer(2, 'OPEN'), { position: 0, pullRequest: null }, layer(1, 'MERGED')];
  return { repository: { issueOrPullRequest: { __typename: 'PullRequest', stack: { number: 2, baseRefName: 'main', entries: { nodes } } } } };
};
const layered = await stack.fetchPullStack(pullQuery);
assert.equal(layered.layers[0].state, 'merged');
assert.equal(layered.layers.length, 2);
octokit.graphql = () => ({});
await assert.rejects(stack.fetchPullStack(pullQuery), { name: 'ZodError' });
console.log(JSON.stringify({ documents, layered }));

const rate = await load('rate-limit');
const now = Date.now;
const warn = console.warn;
const warnings = [];
let ms = 100000;
try {
  console.warn = message => warnings.push(message);
  Date.now = () => ms;
  const error = { request: { url: 'https://api.private.ghe.com/foo' }, response: { status: 403, headers: new Headers({ 'retry-after': '99999' }) } };
  assert.equal(rate.hostFromError(error), 'private.ghe.com');
  assert.equal(rate.hostFromError({ request: { url: 'invalid' } }), 'github.com');
  assert(rate.noteIfGitHubRateLimit(error));
  rate.noteGitHubRateLimit({}, 'private.ghe.com');
  assert.equal(warnings.length, 1);
  assert(rate.isGitHubRateLimited('PRIVATE.GHE.COM'));
  assert.equal(rate.isGitHubRateLimited(), false);
  ms += 900000;
  assert.equal(rate.isGitHubRateLimited('api.private.ghe.com'), false);
  assert.equal(rate.noteIfGitHubRateLimit({ status: 404 }), false);
  assert.equal(rate.isGitHubRateLimitError({ status: 403, message: 'RATE LIMIT' }), true);
  rate.noteGitHubRateLimit({ response: { headers: { 'x-ratelimit-reset': '1002' } } });
  assert.equal(rate.isGitHubRateLimited(), true);
  ms += 2001;
  assert.equal(rate.isGitHubRateLimited(), false);
} finally {
  console.warn = warn;
  Date.now = now;
}
console.log(JSON.stringify(warnings));

const waiting = await load('merge-when-ready');
const queueLog = [];
const waitTarget = { ...target, base: 'main', headSha: expectedHeadSha };
const queuedPull = {
  id: 'id', state: 'OPEN', headRefOid: expectedHeadSha, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
  isInMergeQueue: false, autoMergeRequest: null,
};
octokit.graphql = function(query, variables) {
  assert.equal(this, octokit);
  queueLog.push({ query, variables });
  if (query.startsWith('query')) return { repository: { pullRequest: queuedPull, mergeQueue: { id: 'queue' } } };
  if (query.includes('enablePullRequestAutoMerge')) {
    queuedPull.isInMergeQueue = true;
    queuedPull.autoMergeRequest = { enabledAt: '2025', mergeMethod: 'SQUASH' };
    return { enablePullRequestAutoMerge: { pullRequest: queuedPull } };
  }
  if (query.includes('dequeuePullRequest')) {
    queuedPull.isInMergeQueue = false;
    return { dequeuePullRequest: {} };
  }
  return { disablePullRequestAutoMerge: { pullRequest: { autoMergeRequest: null } } };
};
assert.equal(await waiting.enableMergeWhenReady(octokit, project, { ...waitTarget, headSha: 'other' }, 'merge'), null);
assert.equal((await waiting.enableMergeWhenReady(octokit, project, waitTarget, 'squash')).outcome, 'queued');
assert.equal((await waiting.cancelWaitingMerge(octokit, project, waitTarget)).outcome, 'cancelled');
assert.equal(queueLog.length, 7);
octokit.graphql = () => ({});
await assert.rejects(waiting.readWaitingMerge(octokit, project, waitTarget), { code: 'MALFORMED_PROVIDER_RESPONSE' });
assert.equal(await waiting.enableMergeWhenReady(octokit, project, waitTarget, 'merge'), null);
console.log(JSON.stringify(queueLog));

const { mergePullRequest } = await load('merge-pull-request');
const mergeInput = { octokit, project, target: waitTarget, method: 'merge', bypassRules: false };
const merges = [];
octokit.request = function(endpoint, query) {
  assert.equal(this, octokit);
  merges.push({ endpoint, query });
  return endpoint.startsWith('PUT') ? { data: { status: 'pending', details: { uuid: 'operation' } } } : { data: { status: 'merged' } };
};
assert.deepEqual(await mergePullRequest(mergeInput), { merged: true });
assert.equal(merges.length, 2);
octokit.request = async () => { throw { status: 404 }; };
octokit.graphql = async () => ({ repository: { pullRequest: { mergeStateStatus: 'UNKNOWN' } } });
await assert.rejects(mergePullRequest(mergeInput), { status: 409 });
octokit.graphql = async () => ({ repository: { pullRequest: { mergeStateStatus: 'CLEAN' } } });
pulls.merge = function(query) { assert.equal(this, pulls); merges.push(query); return { data: { merged: true } }; };
assert.deepEqual(await mergePullRequest(mergeInput), { merged: true });
octokit.request = (endpoint, query) => { merges.push(query); throw { response: { status: 409, data: { status: 'enqueued' } } }; };
assert.deepEqual(await mergePullRequest(mergeInput), { merged: false, outcome: 'queued' });
await assert.rejects(mergePullRequest({ ...mergeInput, bypassRules: true }), { status: 409, code: 'SOURCE_CONTROL_MUTATION_REJECTED' });
octokit.request = () => { throw failure; };
await assert.rejects(mergePullRequest(mergeInput), err => err === failure);
octokit.request = () => ({ data: { status: 'failed', details: { message: 'failed merge' } } });
await assert.rejects(mergePullRequest(mergeInput), { status: 422, message: 'failed merge' });
console.log(JSON.stringify(merges));

const map = await load('mappers');
const identity = { provider: 'github', instance: 'github.com' };
const ghUser = { login: 'author', id: 1, avatar_url: 'unsafe:avatar', email: 'user@example.invalid' };
const mappedRepo = map.mapProject({ owner: 'o', repo: 'r', url: 'bad', defaultBranchSha: '' }, identity);
const issue = { number: 2, title: 'Bug', html_url: 'https://github.com/o/r/issues/2', state: 'open', user: ghUser, labels: [{ name: 'fix' }], assignees: [ghUser, null] };
assert.equal(map.requireGitHubIssue(issue, 'bad issue'), issue);
assert.throws(() => map.requireGitHubIssue({ ...issue, labels: ['bad'] }, 'bad issue'), { code: 'MALFORMED_PROVIDER_RESPONSE' });
assert.equal(map.requireGitHubRepoNetwork(repos, repo.renamedFrom), repos);
assert.equal(map.isNetworkRepository(repo, repo.renamedFrom), true);
assert.equal(map.matchesGitHubRepositoryUrl('private@private.ghe.com:o/r.git', 'o', 'r'), true);
assert.equal(map.matchesGitHubRepositoryUrl('https://github.com/o/r.git/', 'O', 'r', 'other.example'), false);
assert.equal(map.matchesGitHubRepositoryUrl('ssh://alice@github.com/o/r', 'o', 'r'), false);
const pull = { ...issue, base: { ref: 'main' }, head: { ref: 'feature', sha: 'abc', repo: { owner: { login: 'o' }, name: 'r', html_url: 'https://github.com/o/r', ssh_url: 'git@github.com:o/r.git' } }, merged: true };
assert.equal(map.requireGitHubPullRequest(pull, 'bad pull'), pull);
const mappedPull = map.mapChangeRequest(pull, mappedRepo, identity);
assert.equal(mappedPull.project, mappedRepo);
const comment = { id: 21, user: ghUser, body: 'OK', html_url: 'https://example.invalid', path: 'a', line: 42 };
assert.equal(map.requireGitHubReviewComment(comment), comment);
const file = { filename: 'a', status: 'added', additions: 2, deletions: 0, changes: 2 };
assert.equal(map.requireGitHubPullFile(file), file);
const run = { id: 3, name: 'check', status: 'completed', app: { slug: 'app' }, output: {}, conclusion: 'success' };
assert.equal(map.requireGitHubCheckRuns([run])[0], run);
assert.throws(() => map.requireGitHubStatuses([{ state: 'none' }]), { code: 'MALFORMED_PROVIDER_RESPONSE' });
const job = map.mapWorkflowJob({ runId: 2, job: { id: 3, name: 'job', steps: [null, { name: 'run', number: 0 }] } });
const annotations = map.mapAnnotations([{ message: 'oops', start_line: 0, end_line: 1 }, null]);
const check = map.mapCheckRun(run, { job, annotations }, identity);
assert.equal(check.job, job);
assert.equal(check.annotations, annotations);
const ciRuns = [check, map.mapCommitStatus({ state: 'error', description: 'failed' }, identity)];
const ci = map.mapCI(summary, ciRuns);
assert.equal(ci.runs, ciRuns);
assert.notEqual(ci.summary, summary);
assert(Object.hasOwn(check.output, 'text'));
console.log(JSON.stringify({ mappedRepo, mappedPull, issue: map.mapIssue(issue, mappedRepo, identity), comment: map.mapReviewComment(comment, identity),
  file: map.mapFile(file), ci, account: map.mapAccount({ id: 'cli', source: 'gh-cli' }, identity) }));

const roster = await load('review-summaries');
const timeline = await load('references');
const reviewLog = [];
const reviewNodes = reviews.map((r, i) => ({ ...r, databaseId: i + 1, body: '', url: 'https://example.invalid' }));
const pageInfo = { hasNextPage: false };
octokit.graphql = function(query, variables) {
  assert.equal(this, octokit);
  reviewLog.push({ query, variables });
  if (query.includes('ReferenceReviews')) return { repository: { pullRequest: {
    reviews: { nodes: [reviewNodes[1], null] }, latestOpinionatedReviews: { nodes: reviewNodes, pageInfo }, latestReviews: { nodes: [{}], pageInfo },
  } } };
  const source = { __typename: 'PullRequest', number: 2, url: 'https://example.invalid' };
  return { repository: { issueOrPullRequest: { timelineItems: { nodes: [null, { source, willCloseTarget: false }, { source: { ...source, number: '3' } }] } } } };
};
const readRoster = () => roster.readReferenceReviews(octokit, 'o', 'r', 42);
const surface = await roster.readPullReviewSurface(readRoster(), requests, { state: 'OPEN', permission: 'WRITE' });
assert.equal(surface.reviews.length, 2);
assert.equal(surface.reviews[0].id, '1');
assert.equal(surface.canDismissReviews, true);
const context = await roster.readReviewContext(octokit, repo, 42, [requestedReviewer], identity);
assert.equal(context.reviewerStates[0].state, 'approved');
pageInfo.hasNextPage = true;
assert.equal(await readRoster(), undefined);
const references = await timeline.referencesField(octokit, 'o', 'r', 42);
assert.equal(references.references.length, 1);
assert.equal(references.references[0].willCloseTarget, false);
octokit.graphql = () => { throw failure; };
assert.deepEqual(await timeline.referencesField(octokit, 'o', 'r', 42), {});
assert.deepEqual(await roster.readReviewContext(octokit, repo, 42, [], identity), { reviewers: [] });
console.log(JSON.stringify({ reviewLog, surface, context, references }));

const { readPullContextParts } = await load('pull-context-reads');
const partsLog = [];
const partsClient = { rest: { issues: {
  listComments: async vars => { partsLog.push(vars); return { data: [comment] }; },
}, pulls: {
  listReviewComments: async vars => { partsLog.push(vars); return { data: [comment] }; },
  listFiles: async vars => { partsLog.push(vars); return { data: [file] }; },
} }, graphql: async () => { throw failure; } };
const partInput = { octokit: partsClient, route: { owner: 'o', repo: 'r' }, number: 42, identity,
  readChecks: async () => check, readDiff: async () => file, requestedReviewers: [requestedReviewer] };
const parts = await readPullContextParts(partInput);
assert.equal(parts.checks, check);
assert.equal(parts.diff, file);
assert.equal(parts.files[0].path, 'a');
partsClient.rest.issues.listComments = async () => { await Promise.resolve(); throw failure; };
partInput.readDiff = async () => { throw refused; };
await assert.rejects(readPullContextParts(partInput), err => err === failure);
console.log(JSON.stringify({ partsLog, parts }));

const draft = await load('review-draft');
const draftLog = [];
const pendingComment = { id: 'm', body: 'draft', path: 'a', line: 42, subjectType: 'FILE' };
const draftReview = { id: 'r', viewerDidAuthor: true, body: '', comments: { nodes: [pendingComment] } };
const draftThread = { id: 't', path: 'a', line: 42, diffSide: 'LEFT', subjectType: 'LINE', isResolved: true, isOutdated: false,
  viewerCanReply: true, viewerCanResolve: false, viewerCanUnresolve: true,
  comments: { nodes: [{ ...pendingComment, state: 'PENDING', createdAt: '', url: '' }, { id: 'other', body: 'public', state: 'PUBLISHED', createdAt: '', url: '' }] } };
octokit.graphql = async (query, vars) => {
  draftLog.push({ query, vars });
  const pullRequest = { viewerDidAuthor: false, headRefOid: 'head', reviews: { nodes: [null, draftReview] },
    reviewThreads: { pageInfo: { hasNextPage: !vars.after, endCursor: 'next' }, nodes: vars.after ? [draftThread] : [] } };
  return { repository: { pullRequest } };
};
const draftState = await draft.fetchReviewState(pullQuery);
assert.equal(draftState.draft.comments[0].side, 'old');
assert.equal(draftState.draft.comments[0].line, null);
assert.equal(draftState.threads[0].canResolve, true);
assert.equal(draftState.threads[0].comments.length, 1);
assert.deepEqual(await draft.readPendingReview(pullQuery), { id: 'r', commit: null });
octokit.graphql = () => ({});
await assert.rejects(draft.fetchReviewState(pullQuery), { status: 404 });
console.log(JSON.stringify({ draftLog, draftState }));

const media = await load('media');
const secretOf = url => Buffer.from(url).toString('base64url');
const mediaInput = {
  secret: secretOf('https://raw.githubusercontent.com/o/r/feature/a/photo%20test.jpg'), instance: 'github.com',
  repository: { owner: 'O', repo: 'r' }, token: 'fixture', range: 'bytes=0-8', signal: new AbortController().signal,
};
assert.throws(() => media.decodeGitHubMediaSecret(secretOf('http://github.com/x/y')), { status: 400 });
assert.throws(() => media.gitHubMediaRequest(mediaInput.secret, 'github.com', repo), /another repository/);
const mediaLog = [];
let cancelReason;
const bytes = Uint8Array.from([255, 216, 255, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const body = new ReadableStream({
  start(controller) { controller.enqueue(bytes.slice(0, 1)); controller.enqueue(bytes.slice(1)); },
  cancel(reason) { cancelReason = reason; },
});
const response = await media.readGitHubMedia({ ...mediaInput, fetch: async (url, options) => {
  const { headers, redirect, signal } = options;
  mediaLog.push({ url, redirect, range: headers.range, authorized: Boolean(headers.authorization), accept: headers.accept });
  assert(signal instanceof AbortSignal);
  if (mediaLog.length === 1) return new Response('missing', { status: 404 });
  if (mediaLog.length === 2) return Response.redirect('https://example.invalid/picture');
  assert.equal(headers.authorization, undefined);
  return new Response(body, { headers: { 'content-type': 'application/octet-stream', 'content-length': '13' } });
} });
assert.equal(response.headers.get('content-type'), 'image/jpeg');
assert.equal(response.headers.get('content-length'), null);
const reader = response.body.getReader();
assert.deepEqual((await reader.read()).value, bytes);
await reader.cancel(failure);
assert.equal(cancelReason, failure);
const typed = new Response('ok', { headers: { 'content-type': 'text/plain' } });
const attachment = { ...mediaInput, secret: secretOf('https://github.com/user-attachments/assets/one') };
assert.equal(await media.readGitHubMedia({ ...attachment, fetch: async (_, { headers }) => {
  assert.equal(headers.range, mediaInput.range);
  return typed;
} }), typed);
await assert.rejects(media.readGitHubMedia({ ...attachment, fetch: () => Response.redirect('http://example.invalid') }), { status: 400 });
assert.equal(media.sniffMediaType(Buffer.from('....ftypisom')), 'video/mp4');
assert.equal((await media.readGitHubMedia({ ...attachment, fetch: () => new Response(new Uint8Array([0])) })).status, 415);
console.log(JSON.stringify(mediaLog));

const summaries = await load('pr-summaries');
const ref = { owner: 'o', repo: 'r', number: 42 };
assert.deepEqual(summaries.parseSummaryRefs([ref, { ...ref, owner: ' O ' }]), [{ ...ref, owner: 'O' }]);
assert.equal(summaries.parseSummaryRefs([{ ...ref, repo: 'bad/path' }]), null);
const contexts = [
  { __typename: 'CheckRun', name: 'lint', databaseId: 1, checkSuite: null, status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: null },
  { __typename: 'CheckRun', name: 'lint', databaseId: 2, checkSuite: null, status: 'QUEUED', conclusion: null, startedAt: null },
  { __typename: 'StatusContext', context: 'test', state: 'ERROR' },
];
assert.deepEqual(summaries.unpassedCheckNames(contexts), ['lint', 'test']);
assert.equal(summaries.summarizeCheckContexts(contexts).total, 2);
const prNode = { number: 42, title: 'pr', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND', headRefOid: 'abc',
  baseRefName: 'main', comments: { totalCount: 1 }, reviews: { totalCount: 2 }, commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: contexts } } } }] },
  recentReviews: { nodes: [{ author: { login: 'test', __typename: 'Bot' }, submittedAt: '2025' }] } };
const summaryCalls = [];
const summaryArgs = { octokit, refs: [{ ...ref, queueRemoval: true }], issueRefs: [ref], discussionRefs: [ref], details: true };
const summaryData = { a0: { pullRequest: prNode }, a1: { issue: { number: 42, title: 'issue', state: 'CLOSED', stateReason: 'NOT_PLANNED' } },
  a2: { discussion: { number: 42, title: 'thread', closed: true, isAnswered: false, stateReason: 'OUTDATED' } } };
octokit.graphql = async (query, vars) => { summaryCalls.push({ query, vars }); if (query.includes('queueRemoval')) throw { status: 504 }; return summaryData; };
const summaryResult = await summaries.fetchPrSummaries(summaryArgs);
assert.equal(summaryCalls.length, 2);
assert.deepEqual(summaryResult.summaries[0].failedChecks, ['test']);
assert.equal(summaryResult.issueSummaries[0].state, 'not_planned');
assert.equal(summaryResult.discussionSummaries[0].state, 'outdated');
summaryData.a0.queueRemoval = { timelineItems: { nodes: [{ id: 'one', createdAt: '2026-01-02T00:00:00Z', reason: 'STALE' }] } };
octokit.graphql = () => { throw { errors: [{ path: ['a0', 'queueRemoval', 'timelineItems', 'nodes', 0, 'reason'] }], data: summaryData }; };
const partial = await summaries.fetchPrSummaries(summaryArgs);
assert.deepEqual(partial.summaries[0].latestQueueRemoval, { id: 'one', createdAt: '2026-01-02T00:00:00Z' });
const limited = { errors: [{ type: 'RATE_LIMITED' }], data: summaryData };
octokit.graphql = () => { throw limited; };
await assert.rejects(summaries.fetchPrSummaries(summaryArgs), err => err === limited);
const widths = [];
octokit.graphql = (_, variables) => { widths.push(Object.keys(variables).length); return {}; };
await summaries.fetchPrSummaries({ octokit, refs: Array(26).fill(ref) });
assert.deepEqual(widths, [75, 3]);
console.log(JSON.stringify({ summaryCalls, summaryResult, partial }));

const side = await load('pull-side-reads');
const holdsLog = [];
const eligibility = { ...queuedPull, headRefOid: 'head', isDraft: false, mergeStateStatus: 'BEHIND', viewerCanMergeAsAdmin: true, mergeQueue: { id: 'queue' } };
const holdsData = {
  reviewDecision: null, latestOpinionatedReviews: { nodes: [] }, reviewThreads: { nodes: [{ isResolved: false }] },
  baseRef: { refUpdateRule: { requiredApprovingReviewCount: 1, requiredStatusCheckContexts: ['extra', 'test'], requiresConversationResolution: true }, rules: null },
  headCommit: { nodes: [{ commit: { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: contexts.map(row => ({ ...row, isRequired: true })) } } } }] },
};
octokit.graphql = async (document, variables) => {
  if (document.includes('PullStack')) throw failure;
  holdsLog.push({ document, variables });
  return { repository: { pullRequest: document.includes('MergeBypassHolds') ? holdsData : eligibility } };
};
const sideResult = await side.readPullSideReads(pullQuery);
assert.equal('stack' in sideResult, false);
assert.deepEqual(sideResult.mergeBypass.holds.map(row => row.kind), ['review', 'checks', 'conversations', 'behind', 'queue']);
assert.deepEqual(sideResult.mergeBypass.holds[1].names, ['lint', 'test', 'extra']);
octokit.graphql = document => document.includes('PullStack') ? { repository: null } : Promise.reject(failure);
assert.deepEqual(await side.readPullSideReads(pullQuery), { stack: null });
console.log(JSON.stringify({ sideResult, holdsLog }));

{
const finder = await load('reference-search');
const { searchLinkedReference } = await load('linked-reference');
const { pullListSearchQuery } = await load('pull-list-query');
const folder = { directory: '/a', repositoryId: 'r', provider: 'github', instance: 'github.com', accountId: 'a', bindingRevision: 0, primaryRemote: 'origin' };
const normalized = finder.readReferencesAcrossRequest({ contexts: [folder, folder], kind: 'pull', labels: [' bug ', 'bug', ''] });
assert.equal(normalized.contexts.length, 1);
assert.deepEqual(normalized.directories, ['/a', '/a']);
assert.deepEqual(normalized.labels, ['bug']);
assert.deepEqual(finder.readPullStatusRefs('o/r#42, O/r#42@GitHub.com'), [{ ...ref, owner: 'O' }]);
const searchRepo = { owner: 'o', repo: 'r', source: 'origin', directory: '/a' };
const filter = { kind: 'issue', state: 'closed', people: 'created', text: ' label:"bug" ', labels: ['Bug', 'one"two'] };
const listText = pullListSearchQuery({ ...filter, repos: [searchRepo] });
assert.equal(listText, 'repo:o/r is:pr is:closed sort:updated-desc author:@me label:"one\\"two" label:"bug" is:unmerged');
let activeReads = 0;
let peakReads = 0;
const ordered = await finder.mapReferencesAcross(Array(9).fill(folder), async (entry, i) => {
  assert.equal(entry, folder);
  peakReads = Math.max(peakReads, ++activeReads);
  await new Promise(resolve => setImmediate(resolve));
  activeReads--;
  return i;
});
assert.equal(peakReads, 4);
assert.deepEqual(ordered, Array.from({ length: 9 }, (_, i) => i));
const issueNode = { __typename: 'Issue', title: 'Bug', number: 42, url: 'u', author: null, body: null, labels: null,
  comments: { totalCount: 0 }, repository: { owner: { login: 'O' }, name: 'R' }, createdAt: null, updatedAt: '2025', state: 'CLOSED', stateReason: 'DUPLICATE' };
const searchCalls = [];
const group = (accountId, updatedAt) => ({ accountId, authority: 'github.com', host: 'github.com', repos: [searchRepo], octokit: {
  async graphql(query, vars) {
    searchCalls.push({ query, vars });
    if (!updatedAt) throw failure;
    if (query.includes('ReferenceLookup')) throw { data: { a0: { issueOrPullRequest: issueNode } } };
    const hasNextPage = accountId === 'a' && !vars.after;
    return { search: { issueCount: 2, pageInfo: { hasNextPage, endCursor: hasNextPage ? 'next' : null }, nodes: [null, { ...issueNode, updatedAt: vars.after ? '2021' : updatedAt }] } };
  },
} });
const groups = [group('a', '2025'), group('b', '2024'), group('c')];
const failedGroups = [];
const across = { ...filter, groups, onGroupError: async (entry, err) => { assert.equal(entry, groups[2]); assert.equal(err, failure); failedGroups.push(entry); } };
const firstPage = await finder.searchGitHubReferencesAcross(across);
assert.equal(firstPage.items.length, 1);
assert.equal(firstPage.items[0].directory, '/a');
const secondPage = await finder.searchGitHubReferencesAcross({ ...across, cursor: firstPage.cursor });
assert.equal(failedGroups.length, 1);
assert.deepEqual(secondPage.items.map(item => item.updatedAt), ['2024', '2021']);
await assert.rejects(finder.searchGitHubReferencesAcross({ ...across, cursor: firstPage.cursor, text: 'other' }), { code: 'INVALID_REFERENCES_CURSOR', status: 400 });
const linked = await searchLinkedReference({ ...filter, octokit: groups[0].octokit, instance: 'github.com', link: 'https://github.com/o/r/issues/42' });
assert.equal(linked.items[0].state, 'duplicate');
const detailComment = { author: null, body: 'ok', createdAt: '2023', url: 'u', viewerCanDelete: false, databaseId: 1 };
const lineComment = { ...detailComment, line: null, path: 'a', originalLine: 3, originalStartLine: 2, diffHunk: '@@ -1 +1 @@\r\n first\r\n-old\r\n+new' };
const pullDetailNode = { __typename: 'PullRequest', number: 42, state: 'OPEN', reviewDecision: null, headCommit: { nodes: [] }, reviewRequests: { nodes: [] },
  additions: 3, deletions: 1, changedFiles: 1, comments: { totalCount: 1, nodes: [detailComment] }, commits: { totalCount: 0, nodes: [] }, reviews: { nodes: [] } };
octokit.graphql = async query => {
  if (query === detail.DETAIL_QUERY) return { repository: { issueOrPullRequest: pullDetailNode, viewerPermission: 'WRITE' } };
  if (query === detail.DETAIL_THREADS_QUERY) return { repository: { pullRequest: { reviewThreads: { nodes: [{ ...draftThread, comments: { nodes: [lineComment] } }] } } } };
  if (query.includes('DiscussionDetail')) return { repository: { discussion: { number: 42, locked: true, viewerCanUpdate: false, viewerCanClose: true, viewerCanReopen: false,
    category: { isAnswerable: true }, comments: { totalCount: 1, nodes: [{ ...detailComment, id: 'm', isAnswer: true, viewerCanMarkAsAnswer: false, viewerCanUnmarkAsAnswer: true, replies: { nodes: [] } }] } } } };
  throw failure;
};
const pullDetail = await finder.fetchReferenceDetail(pullQuery);
assert.deepEqual(pullDetail.comments[1].excerpt, { startLine: 2, lines: ['first', 'new'] });
const discussionDetail = await finder.fetchDiscussionDetail(pullQuery);
assert.equal(discussionDetail.comments[0].answer.canChange, true);
console.log(JSON.stringify({ searchCalls, firstPage, secondPage, linked, pullDetail, discussionDetail }));
}
