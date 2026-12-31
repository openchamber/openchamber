import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createProvider } = await import(pathToFileURL(resolve(process.argv[2], 'lib/gitlab/provider.js')));
const instance = 'https://gitlab.example';
const user = { id: 21, username: 'developer', name: 'Dev' };
const account = { id: 'key', credentialId: 'key', token: 'test-only', user: { login: 'developer', id: 21 },
  source: 'pat', providerUserId: `${instance}#21`, credentialRevision: 4, status: 'valid', scope: 'api' };
const data = { activeAccountId: 'key', accounts: [account], cliDisabled: true, cliActive: false };
const out = [];
const calls = [];
const store = { readInstance: async () => data, readAccount: async (_, id) => id === account.id ? account : null,
  listInstances: async () => [instance], listAccounts: async () => [account], setAccount: async () => account,
  setCliActive: async (_, active) => { data.cliActive = active; } };
const events = { connected: async event => calls.push(event), invalidated: async id => calls.push(id) };
const authError = new Error('test failure');
const headSha = 'a'.repeat(40);
const project = { id: '23', owner: 'work', name: 'app', cloneUrl: `${instance}/work/app.git` };
const target = { number: 12, project, head: 'feature', base: 'main', headSha };
const context = { target, instance, directory: '/offline', primaryRemote: 'origin' };
const resolved = { providerTarget: { projectId: '23', number: 12 }, target };
let count = 0;
const provider = createProvider({ store, events, fetch: async () => Response.json(user),
  execFile: async () => ({ stdout: 'cli-only\n', stderr: '' }),
  createClient: ({ token, tokenType }) => {
    assert.equal(token, 'test-only');
    assert.equal(tokenType, 'token');
    return {};
  },
  createResourceService({ canonicalReads, providerUserId }) {
    count++;
    calls.push([canonicalReads, providerUserId]);
    const service = { changeRequestContext: async () => ({ changeRequest: target }), listLabels: async () => { throw authError; } };
    for (const name of ['createChangeRequest', 'updateChangeRequest', 'mergeChangeRequest', 'readyChangeRequest', 'draftChangeRequest',
      'commentChangeRequest', 'startThread', 'replyToThread', 'resolveThread', 'commentIssue', 'updateIssue', 'updateChangeRequestComment',
      'deleteChangeRequestComment', 'updateIssueComment', 'deleteIssueComment', 'reviewChangeRequest', 'setChangeRequestBase',
      'rebaseChangeRequest', 'addReviewComment', 'updateReviewComment', 'deleteReviewComment', 'discardReview', 'dismissReview',
      'setChangeRequestState', 'setIssueState', 'setLabels', 'setReviewers', 'setIssueAssignees', 'reconcileCreateMutation',
      'reconcileChangeRequestMutation', 'reconcileThreadResolve', 'reconcileIssueUpdate', 'reconcileChangeRequestComment', 'reconcileIssueComment',
      'reconcileChangeRequestBase', 'reconcileRebaseMutation', 'reconcileReviewDismiss', 'reconcileStateMutation', 'reconcileSetMutation',
      'reconcileIssueAssignees']) {
      service[name] = async (...args) => { calls.push([name, args]); return { merged: true, message: 'detail' }; };
    }
    return service;
  },
});
const { auth, resources, mutations } = provider;
out.push(await auth.status({ instance }), await auth.accounts({ instance }), await auth.listConnectedAccounts(),
  await auth.connectToken({ instance, token: 'test-only' }));
await assert.rejects(auth.resolveAccount({ instance, accountId: 'missing' }), { status: 401, sourceControlAccountUnavailable: true });
const session = await auth.resolveAccount({ instance });
assert(Object.isFrozen(session));
assert(!('token' in session));
const args = { session, context, project, number: 12, expectedHeadSha: headSha.toUpperCase(), requestedRemoteName: 'origin' };
const source = await resources.resolveChangeRequestSource(args);
assert.equal(source.context, context);
assert(Object.isFrozen(source));
out.push(session, source, await resources.readChangeRequestHead(args), mutations.routes);
await assert.rejects(resources.resolveChangeRequestSource({ ...args, expectedHeadSha: 'other' }), { status: 409 });
await assert.rejects(resources.listLabels(args), error => error === authError && error.sourceControlIdentity.accountId === 'key');
data.cliDisabled = false;
const cli = `${instance}#cli:21`;
out.push(await auth.activate({ instance, accountId: cli }), await auth.resolveAccount({ instance, accountId: cli }),
  await auth.resolveAccount({ instance }), await auth.readCurrentAccountId({ instance }));
const credential = { accountId: 'key', credentialRevision: 4 };
const actor = { provider: 'gitlab', instance, accountId: 'key' };
const fields = { body: ' text ', title: ' title ', draft: true, expectedHeadSha: headSha, base: ' next ', threadId: 'thread-1',
  resolved: false, commentId: 99, method: provider.descriptor.capabilities.merge.methods[0], labels: ['b', 'a', 'a'],
  reviewers: ['1'], assignees: ['3'], state: 'closed', verdict: 'approve', position: { path: 'file', side: 'new', line: 3 } };
for (const route of mutations.routes) {
  for (const input of [fields, {}, { ...fields, body: '', threadId: 'bad/path', commentId: 'x', assignees: ['bad'] }]) {
    let prepared;
    try { prepared = mutations.prepare({ route, input, context, credential, actor }); }
    catch (error) {
      assert.equal(error.code, 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT');
      out.push([route, error.message, error.status]);
      continue;
    }
    out.push([route, prepared.kind, prepared.input, prepared.digest(target)]);
    if (input !== fields) continue;
    const step = { route, input: prepared.input, kind: prepared.kind, resolved, session };
    out.push(await mutations.perform(step), await mutations.reconcile(step));
  }
}
assert.equal(count, 1);
console.log(JSON.stringify([out, calls]));
