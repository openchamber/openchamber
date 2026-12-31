import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const path = resolve(process.argv[2], 'build/server/lib/github/mutations.js');
const { createGitHubMutations } = await import(pathToFileURL(path));
const calls = [];
const actor = { accountId: 'mine', provider: 'github', instance: 'github.com' };
const credential = { accountId: 'mine', credentialRevision: 4 };
const session = { ...actor, ...credential };
const project = { owner: 'o', name: 'r', id: 'o/r' };
const repo = { owner: 'o', repo: 'r', source: 'origin', host: 'github.com' };
const headSha = 'a'.repeat(40);
const target = { project, number: 2 };
const context = { repositoryId: 'id', primaryRemote: 'origin', bindingRevision: 4, directory: '/test', target };
const issue = { number: 2, title: 'Bug', body: 'text', html_url: 'https://github.com/o/r/issues/2', state: 'open', user: { login: 'author', id: 1 }, labels: [], assignees: [] };
const root = { owner: { login: 'o' }, name: 'r', html_url: 'https://github.com/o/r', default_branch: 'main' };
const pull = { ...issue, draft: false, merged: false, node_id: 'p', base: { ref: 'branch', repo: root }, head: { ref: 'feat', sha: headSha, repo: root } };
const data = async value => ({ data: value });
const client = { rest: { pulls: { get: () => data(pull), update: args => data({ ...pull, ...args, base: pull.base }),
  create: args => { calls.push(args); return data(pull); },
  list: args => { calls.push(args); return data(args.state === 'all' ? [pull] : [{ number: 1, head: { repo: root, ref: 'branch' } }]); },
  listRequestedReviewers: () => data({ users: [{ login: 'old' }] }), requestReviewers: args => calls.push(args), removeRequestedReviewers: args => calls.push(args),
  createReview: args => { calls.push(args); return data({ state: 'APPROVED' }); },
}, issues: { get: () => data(issue), update: args => data({ ...issue, ...args }), createComment: () => data({ id: 10 }),
  getComment: () => data({ body: 'text', issue_url: 'https://api.github.com/repos/O/r/issues/2' }), updateComment: args => data(args), deleteComment: () => data(null),
} }, request: async (method, args) => { calls.push([method, args]); return data([]); },
  graphql: async (doc, vars) => {
    calls.push([doc, vars]);
    if (doc.includes('discussion(number:')) return { repository: { discussion: { ...issue, id: 'D', closed: false, labels: { nodes: [{ id: 'old', name: 'old' }] } } } };
    if (doc.includes('... on DiscussionComment')) return { node: { __typename: 'DiscussionComment', discussion: { number: 2, repository: root }, isAnswer: true, body: 'text' } };
    if (doc.includes('label(name:')) return { repository: { l0: { id: 'new' } } };
    if (doc.includes('LabelsToLabelable') || doc.includes('LabelsFromLabelable') || doc.includes('deleteDiscussionComment')) return {};
    if (doc.includes('updateDiscussionComment')) return { updateDiscussionComment: { comment: { id: '7', body: 'text' } } };
    if (doc.includes('updateDiscussion(')) return { updateDiscussion: { discussion: { id: 'D', title: 'Bug', body: 'text' } } };
    if (doc.includes('markDiscussionCommentAsAnswer')) return { markDiscussionCommentAsAnswer: { discussion: { id: 'D' } } };
    if (doc.includes('closeDiscussion')) return { closeDiscussion: { discussion: { closed: true } } };
    if (doc.includes('addDiscussionComment')) return { addDiscussionComment: { comment: { id: '7' } } };
    if (doc.includes('convertPullRequestToDraft')) return { convertPullRequestToDraft: { pullRequest: { id: 'p', isDraft: true } } };
    throw new Error(doc);
  },
};
const options = { descriptor: { limits: { commentMaxLength: 500, labelsMax: 3, reviewersMax: 3, assigneesMax: 3 } },
  octokitOf: value => { assert.equal(value, session); return client; }, resolveRepo: async () => ({ repo }),
  resolveNetwork: async api => { assert.equal(api, client); return [repo]; },
  onSucceeded: args => { assert.equal(args.target, target); calls.push('success'); },
  invalidatePulls: async (owner, name, api) => { assert.equal(api, client); calls.push([owner, name]); } };
const api = createGitHubMutations(options);
assert(Object.isFrozen(api) && Object.isFrozen(api.routes));
const output = [];
const input = { title: ' Bug ', body: 'text', draft: false, base: 'next', expectedHeadSha: headSha, method: 'merge', labels: ['new'], reviewers: ['z', 'a', 'z'],
  assignees: ['x'], state: 'closed', answer: true, verdict: 'approve', path: 'a', side: 'new', line: 2, threadId: 'X', resolved: true, commentId: '7', reviewId: 7, message: 'm' };
for (const route of api.routes) {
  const ctx = { ...context, target: route === '/pr/create' ? { project, base: 'branch', head: 'feat' } : route.startsWith('/pr/') ? { ...target, headSha } : target };
  const args = { route, input: route === '/discussions/state' ? { ...input, reason: 'resolved' } : input, context: ctx, actor, credential };
  const prepared = api.prepare(args);
  const row = { route, kind: prepared.kind, input: prepared.input, digest: prepared.digest(target) };
  assert.equal(typeof row.digest, 'string');
  output.push(row);
  const action = { ...prepared, session, context: ctx };
  const replay = await api.resolveTarget({ ...action, replayOf: { target } });
  assert.equal(replay.target, target);
  if (/^\/pr\/(thread|review\/|merge|labels|base|update-branch|rebase)|^\/issues\/(state|labels|assignees)/.test(route)) continue;
  const resolved = route === '/pr/review' ? { target: { ...target, headSha }, providerTarget: {} } : await api.resolveTarget(action);
  row.resolved = resolved;
  row.result = await api.perform({ ...action, resolved });
  row.reconciled = await api.reconcile({ ...action, resolved });
}
assert.equal(output.length, 36);
const update = api.prepare({ route: '/pr/update', input, context, actor, credential });
await assert.rejects(api.resolveTarget({ ...update, session, context: { ...context, target: { ...target, headSha: 'other' } } }), { status: 409, code: 'SOURCE_CONTROL_MUTATION_TARGET_CHANGED' });
await assert.rejects(api.resolveTarget({ ...update, session, context: { ...context, target: { ...target, project: { ...project, owner: 'other' } } } }), { status: 409 });
assert.throws(() => api.prepare({ route: '/pr/merge', input: { method: 'merge', cancel: true, bypassRules: true }, context, actor, credential }), /cancelled merge/);
assert.throws(() => api.prepare({ route: '/pr/review', input: { verdict: 'constructor' }, context, actor, credential }), /review verdict/);
const error = { response: { status: 401 } };
assert.equal(api.classifyError(error), 'failed');
assert.equal(error.status, 401);
assert.equal(api.classifyError({ status: 500 }), 'outcome-unknown');
assert.equal(api.presentError(error).body.error, 'GitHub account is unavailable');
assert.equal(await api.afterSuccess({ session, target }), undefined);
assert.deepEqual(calls.slice(-2), ['success', ['o', 'r']]);
console.log(JSON.stringify({ output, calls }));
