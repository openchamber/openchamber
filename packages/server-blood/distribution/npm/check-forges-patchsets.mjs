import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/gerrit/${name}.js`)));
const { fixtures: f, ORIGIN: origin } = await load('fixtures/fake-fetch');
const { createGerritResourceService, selectChangeForBranch } = await load('resources');
const { createProvider } = await load('provider');
const calls = [];
const out = [];
const branch = { upstreamBranch: 'release', defaultBranch: 'main' };
const changes = ['main', 'release', 'topic'].map((branch, index) => ({ branch, updated: String(index), status: 'NEW' }));
assert.equal(selectChangeForBranch(changes, branch), changes[1]);
assert.equal(selectChangeForBranch(changes, {}), changes[2]);
assert.equal(selectChangeForBranch([], branch), null);
const { project, current_revision: sha, change_id: changeId, _number: number } = f.change;
const primary = { project, name: 'app', owner: 'platform', remoteName: 'origin', repoPath: project };
const resolveProjects = async () => ({ repos: [primary] });
const thread = { id: 'root', author: f.accountSelf, side: 'PARENT', line: 9, range: { start_line: 5 }, message: 'one',
  patch_set: 3, updated: '2025-03-04 10:11:12', unresolved: true };
const reply = { ...thread, id: 'reply', in_reply_to: thread.id, message: 'two', updated: '2025-03-04 12:11:12', unresolved: false };
const old = { ...thread, id: 'previous', patch_set: 2 };
const client = {
  async get(path, query) {
    calls.push(['get', path, query]);
    if (path === '/changes/') return [f.change, f.topLevelChange];
    if (path === '/accounts/self') return f.accountSelf;
    if (path.endsWith('/HEAD')) return 'refs/heads/main';
    if (path.endsWith('/drafts')) return { file: [{ ...old, id: 'draft' }] };
    if (path.endsWith('/comments')) return { file: [reply, thread, old], '/PATCHSET_LEVEL': [thread] };
    if (path.endsWith('/related')) return f.related;
    if (path.endsWith('/files/')) return f.files;
    return f.change;
  },
  async page(path, query, options) {
    calls.push(['page', path, query, options]);
    return { items: path === '/changes/' ? [f.change] : f.branches, hasMore: false };
  },
  async base64(path, query) {
    calls.push(['base64', path, query]);
    return path.endsWith('/patch') ? Buffer.from(f.patch, 'base64') : Buffer.from(query?.parent ? 'before' : 'after');
  },
  async post(path, body) { calls.push(['post', path, body]); return f.reviewResult; },
  async put(path, body) { calls.push(['put', path, body]); return { id: 'draft' }; },
  async delete(path) { calls.push(['delete', path]); },
};
const options = { client, origin, resolveProjects, readUpstreamBranch: async () => 'main', readLocalRevision: async () => ({ sha, changeId }) };
const service = createGerritResourceService({ ...options, reviewThreads: { reply: true, resolve: true } });
const directory = '/offline';
const context = { repositoryId: 'repository', directory, instance: origin, primaryRemote: 'origin', bindingRevision: 4 };
const target = { number, project: { id: project, owner: 'platform', name: 'app' }, headSha: sha };
const resolved = await service.resolveChangeRequestMutation(context, target);
const write = { providerTarget: resolved.providerTarget, expectedTarget: resolved.target };
out.push(resolved, await service.changeRequestStatus(directory, 'feature'),
  await service.listChangeRequests(directory, { labels: ['a"b', '\\'], query: 'a"b  \\c', people: 'reviewRequested', page: 2 }),
  await service.listChangeRequests(directory, { query: ' 42 ', state: 'all' }), await service.projectBranches(directory),
  await service.listReviewerCandidates(directory), await service.changeRequestContext(directory, number, { includeDiff: true, includeTimeline: true }),
  await service.changeRequestPatch(directory, number), await service.changeRequestFileContents(directory, number, { path: 'src/é file' }));
const review = await service.reviewState(directory, number);
assert.equal(review.threads[0].resolved, true);
assert.equal(review.threads[1].outdated, true);
out.push(review, await service.replyToThread({ ...write, threadId: 'root', body: 'test' }),
  await service.addReviewComment({ ...write, position: { path: 'file', side: 'old', line: 9, startLine: 3 }, body: 'draft' }),
  await service.updateReviewComment({ ...write, commentId: 'draft', body: 'edit' }),
  await service.discardReview(write), await service.vote({ ...write, votes: { 'Code-Review': 1 } }),
  await service.reconcileChangeRequestMutation(write.providerTarget, 'change-request-merge'),
  await service.reconcileStateMutation(write.providerTarget, 'open'), await service.reconcileReviewers(write.providerTarget, []));
await assert.rejects(service.changeRequestPatch(directory, number, { revision: 'missing' }), { status: 404 });
await assert.rejects(service.replyToThread({ ...write, threadId: 'previous', body: 'test' }), { status: 409 });
await assert.rejects(service.vote({ ...write, expectedTarget: { headSha: 'changed' }, votes: {} }), { status: 409 });
const account = { id: 'key', credentialId: 'key', token: 'test-only', user: { login: 'sample', id: 8 },
  providerUserId: '8', credentialRevision: 4, status: 'valid' };
const store = { readAccount: async () => account, readInstance: async () => ({ accounts: [account], activeAccountId: 'key' }) };
const provider = createProvider({ ...options, store, events: {}, createClient: () => client });
const session = await provider.auth.resolveAccount({ instance: origin });
const input = { context, project: resolved.target.project, number, directory, session, expectedHeadSha: sha, requestedRemoteName: 'remote' };
const source = await provider.resources.resolveChangeRequestSource(input);
assert.equal(source.sourceProject, source.targetProject);
assert.equal(source.context, context);
assert(Object.isFrozen(source));
out.push(source, await provider.resources.readChangeRequestHead(input), provider.mutations.routes,
  await provider.mutations.perform({ session, route: '/pr/review', resolved, input: { votes: { Verified: 1 } } }),
  await provider.mutations.reconcile({ session, route: '/pr/ready', resolved, input: {} }));
assert.throws(() => provider.mutations.prepare({ route: '/issues/update' }), { status: 400 });
console.log(JSON.stringify([out, calls]));
