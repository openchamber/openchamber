import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/github/${name}.js`)));
const { createGitHubResources, responseError, gitHubRefusalMessage } = await load('resources');
const body = { error: 'bad' };
assert.equal(responseError(400, body).sourceControlResponse.body, body);
assert.equal(gitHubRefusalMessage({ response: { data: { message: ' no ' } } }), ' no ');
const session = { instance: 'github.com', accountId: 'a', credentialRevision: 1 };
const context = { directory: '/a', repositoryId: 'id', provider: 'github', instance: 'github.com', accountId: 'a', bindingRevision: 1, primaryRemote: 'origin' };
const project = { owner: 'o', name: 'r', id: 'o/r' };
const repo = { owner: 'o', repo: 'r', host: 'github.com', source: 'origin', url: 'https://github.com/o/r' };
const upstream = { ...repo, owner: 'other', source: 'upstream' };
const opts = { session, context, directory: '/a', project, remote: 'origin', number: 2, branch: 'feat', page: 1 };
const calls = [];
const data = value => Promise.resolve({ data: value });
const failure = { status: 404 };
const issue = { number: 2, title: 'Bug', html_url: 'https://github.com/o/r/issues/2', state: 'open', user: { login: 'author', id: 1 }, labels: [], assignees: [] };
const pull = { ...issue, base: { ref: 'main' }, head: { ref: 'feat', sha: 'a'.repeat(40), repo: { owner: { login: 'o' }, name: 'r', html_url: repo.url, clone_url: `${repo.url}.git` } } };
const run = { id: 3, name: 'test', status: 'completed', conclusion: 'failure', details_url: 'https://github.com/o/r/actions/runs/2/job/3', output: {} };
let permissionCalls = 0;
const client = { rest: {
  pulls: {
    get(query) { calls.push(query); return data(pull); },
    list: async query => { calls.push(query); if (query.owner === 'other') throw failure; return { data: [pull], headers: { link: 'rel="next"' } }; },
    listReviewComments: () => data([]), listFiles: () => data([]),
  },
  issues: {
    get: () => data(issue), listForRepo: () => data([issue, { pull_request: {} }]), listComments: () => data([]),
    listLabelsForRepo: () => data([{}, { name: 'bug' }]), listAssignees: () => data([{ login: 'user' }]),
  },
  repos: {
    listBranches: query => data(Array(query.page === 1 ? 100 : 1).fill({ name: 'main' })),
    getCombinedStatusForRef: () => data({ statuses: [] }), get: () => data({ default_branch: 'main' }),
    getCollaboratorPermissionLevel: async () => { permissionCalls++; throw { status: 403 }; },
  },
  git: { getRef: () => data({ object: { sha: '123' } }) },
  search: { issuesAndPullRequests: query => { calls.push(query); return data({ total_count: 1002, items: [{ number: 2, repository_url: 'https://api.github.com/repos/o/r' }] }); } },
  checks: { listForRef: () => data({ check_runs: [run] }), listAnnotations: query => { calls.push(query); return data([{ message: 'oops', start_line: 1 }]); } },
  actions: { listJobsForWorkflowRun: query => { calls.push(query); return data({ jobs: [{ id: 3, name: 'test', steps: [] }] }); } },
}, request: () => data('diff --git a b'), graphql: async query => {
  if (query.includes('ReferenceSearch')) return { search: { issueCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } };
  throw failure;
} };
const modules = { checks: await load('checks-summary'), summaries: await load('pr-summaries'), rateLimit: await load('rate-limit'),
  git: { getRemotes: async () => [{ name: 'upstream' }] }, octokit: { getOctokitOrNull: () => client } };
const options = {
  accountOf: value => { assert.equal(value, session); return { octokit: client, user: { login: 'u' } }; },
  load: async () => modules, resolveRepo: async (_, name) => ({ repo: name === 'upstream' ? upstream : repo }),
  resolveNetwork: async (api, dir, remote, strict) => { assert.equal(api, client); assert.deepEqual(strict, { strictErrors: true }); return [repo, upstream]; },
  readContributorProvenance: async () => ({ provenance: { kind: 'contributor-fork', provider: 'github', sourceRef: 'refs/heads/feat', remoteName: 'mine' } }),
  resolvePrStatus: async args => { assert.equal(args.sourceRemoteName, 'mine'); return { repo, pr: pull, defaultBranch: 'main' }; },
};
const api = createGitHubResources(options);
assert(Object.isFrozen(api));
const branch = await api.projectBranches(opts);
assert.equal(branch.length, 101);
assert.deepEqual(await api.listLabels(opts), [{ name: 'bug' }]);
assert.equal((await api.listReviewerCandidates(opts))[0].id, 'user');
assert.deepEqual(await api.issueComments(opts), []);
const issueDTO = await api.getIssue(opts);
const listed = await api.listChangeRequests(opts);
assert.deepEqual(listed.incompleteProjectIds, ['other/r']);
assert.equal(listed.hasMore, true);
const searched = await api.listChangeRequests({ ...opts, page: 20, query: 'hello' });
const issues = await api.listIssues(opts);
assert.equal(issues.items.length, 2);
const head = await api.readChangeRequestHead(opts);
const source = await api.resolveChangeRequestSource({ ...opts, expectedHeadSha: head.headSha });
assert(Object.isFrozen(source));
assert.equal(source.context, context);
const parent = await api.projectUpstream(opts);
const full = { ...opts, includeDiff: true, includeCIDetails: true, includeReferences: true };
const parts = await api.changeRequestContext(full);
assert.equal(parts.diff, 'diff --git a b');
assert.equal(await api.changeRequestContext(full), parts);
api.invalidateContexts({ accountId: 'a' });
assert.notEqual(await api.changeRequestContext(full), parts);
const status = await api.changeRequestStatus(opts);
await api.changeRequestStatus(opts);
assert.equal(permissionCalls, 1);
const refs = await api.references({ ...opts, kind: 'issue', query: 'text' });
const folders = await api.referencesAcross({ body: { contexts: [context, context, { ...context, directory: '/b' }], kind: 'issue' },
  validateReadContext: async row => row.directory === '/b' ? null : row, resolveSession: async () => session });
assert.equal(folders.repositories[0], folders.repositories[1]);
assert.equal(folders.repositories[2].status, 'invalid-context');
await assert.rejects(api.referenceStatuses(opts), e => e.sourceControlResponse.status === 400);
await assert.rejects(api.reviewState(opts), e => e === failure);
await assert.rejects(api.referenceDetail(opts), e => e === failure);
console.log(JSON.stringify({ calls, issueDTO, listed, searched, issues, head, source, parent, parts: { ...parts, fetchedAt: 0 }, status, refs, folders }));
