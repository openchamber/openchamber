import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { fixtures: f, ORIGIN: origin } = await load('gitea/fixtures/fake-fetch');
const { createGiteaResourceService } = await load('gitea/resources');
const { createProvider, GITEA_EDITIONS } = await load('gitea/provider');
const forgejo = await load('forgejo/provider');
const out = [];
const calls = [];
const pull = { ...f.forkPull, merge_base: 'a'.repeat(40) };
const { sha } = pull.head;
const path = '/repos/alice/app';
const draft = { id: 39, user: f.user, state: 'PENDING', commit_id: sha, body: 'draft' };
const client = {
  async get(url, query) {
    calls.push(['get', url, query]);
    if (url === path) return f.upstreamRepo;
    if (url === '/user') return f.user;
    if (url.endsWith('/status')) return f.combinedStatus;
    if (url.endsWith('/comments')) return url.includes('/reviews/') ? f.reviewComments : f.comments;
    if (url.endsWith('/issues/6')) return f.issue;
    if (url.includes('/issues/comments/')) return { issue_url: `${origin}/alice/app/issues/6`, body: 'text' };
    if (url.includes('/pulls/')) return pull;
    throw new Error(`unexpected GET ${url}`);
  },
  async collection(url, query, options) {
    calls.push(['collection', url, query, options]);
    if (url.endsWith('/reviews')) return [...f.reviews, draft];
    if (url.endsWith('/files')) return f.mixedFiles;
    if (url.endsWith('/labels')) return f.labels;
    if (url.endsWith('/branches')) return [{ name: 'main' }];
    if (url.endsWith('/collaborators')) return f.collaborators;
    throw new Error(`unexpected collection ${url}`);
  },
  async page(url, query, options) {
    calls.push(['page', url, query, options]);
    const items = query.type === 'issues' ? [f.issue, { pull_request: {} }] :
      [{ ...pull, repository: { id: 1 }, labels: [{ name: 'a,b' }, { name: 'c' }] }];
    return { items, hasMore: false };
  },
  async text(url, query) { calls.push(['text', url, query]); return url.includes('/raw/') ? 'text' : f.mixedDiff; },
  async patch(url, body) { calls.push(['patch', url, body]); return body; },
  async post(url, body) { calls.push(['post', url, body]); return { id: 95 }; },
  async delete(url, body) { calls.push(['delete', url, body]); },
};
const resolveRepos = async () => ({ repos: [{ owner: 'alice', name: 'app', remoteName: 'origin' }] });
const service = createGiteaResourceService({ origin, client, resolveRepos });
const directory = '/fixture';
const project = { id: '1', owner: 'alice', name: 'app' };
const context = { repositoryId: 'repository', directory, instance: origin, primaryRemote: 'origin', bindingRevision: 4 };
const request = { project, number: 1, headSha: sha };
const resolved = await service.resolveChangeRequestMutation(context, request);
const target = resolved.providerTarget;
const write = { providerTarget: target, expectedTarget: resolved.target };
out.push(resolved, await service.resolveCreateMutation(context, { project, head: 'feature', base: 'main' }),
  await service.resolveIssueMutation(context, { project, number: 6 }), await service.projectUpstream(directory),
  await service.projectBranches(directory), await service.listLabels(directory), await service.listIssues(directory, { people: 'created' }),
  await service.listChangeRequests(directory), await service.listChangeRequests(directory, { people: 'reviewRequested', labels: ['a,b', 'c'] }),
  await service.getIssue(directory, 6), await service.issueComments(directory, 6),
  await service.changeRequestContext(directory, 1, { includeDiff: true }),
  await service.changeRequestFileContents(directory, 1, { path: 'space file', previousPath: 'old/é' }),
  await service.changeRequestPatch(directory, 1), await service.reviewState(directory, 1),
  await service.reviewChangeRequest({ ...write, verdict: 'approve' }),
  await service.addReviewComment({ ...write, body: 'test', position: { path: 'demo', side: 'new', line: 12 } }),
  await service.discardReview(write), await service.reconcileChangeRequestMutation(target, 'change-request-merge'),
  await service.reconcileSetMutation(target, 'change-request-labels', []),
  await service.reconcileStateMutation(target, 'change-request-state', 'closed'));
const reject = async (promise, status) => assert.rejects(promise, cause => {
  assert.equal(cause.status, status);
  out.push([cause.message, cause.code]);
  return true;
});
await reject(service.resolveChangeRequestMutation(context, { ...request, headSha: 'b'.repeat(40) }), 409);
await reject(service.listIssues(directory, { labels: [7] }), 400);
await reject(service.setLabels({ ...write, labels: ['nonexistent'] }), 422);
await reject(service.setReviewers({ ...write, reviewers: ['absent'] }), 422);
await reject(service.deleteIssueComment({ ...write, commentId: '7' }), 409);
const unavailable = createGiteaResourceService({ origin, client: { ...client,
  async get(url) {
    if (url === path) return { ...f.upstreamRepo, parent: { id: 8 } };
    throw Object.assign(new Error('expired'), { status: 401, response: { status: 404 } });
  },
}, resolveRepos });
await reject(unavailable.listIssues(directory), 401);
await service.updateIssueComment({ ...write, expectedTarget: { number: 6 }, commentId: '7', body: 'text' });
const account = { id: 'key', credentialId: 'key', token: 'test-only', user: f.user, providerUserId: '1', credentialRevision: 4, status: 'valid' };
const store = { readAccount: async () => account, readInstance: async () => ({ accounts: [account], activeAccountId: 'key' }) };
assert(Object.isFrozen(GITEA_EDITIONS));
for (const build of [createProvider, forgejo.createProvider]) {
  let count = 0;
  const provider = build({ store, events: {}, createClient() { count++; return client; }, resolveRepos });
  const session = await provider.auth.resolveAccount({ instance: origin });
  const input = { context, project, number: 1, directory, session, expectedHeadSha: sha, requestedRemoteName: 'fork' };
  const source = await provider.resources.resolveChangeRequestSource(input);
  assert.equal(source.context, context);
  assert(Object.isFrozen(source));
  out.push(source, await provider.resources.readChangeRequestHead(input));
  await reject(provider.resources.resolveChangeRequestSource({ ...input, expectedHeadSha: 'b'.repeat(40) }), 409);
  const replay = provider.mutations.resolveTarget({ session, context, kind: 'change-request-update', replayOf: resolved });
  assert.equal(replay.target, resolved.target);
  out.push(replay, await provider.mutations.perform({ session, resolved, route: '/pr/comment', input: { body: 'text' } }),
    await provider.mutations.reconcile({ session, resolved, route: '/pr/draft', input: {} }));
  assert.equal(count, 1);
}
console.log(JSON.stringify([out, calls]));
