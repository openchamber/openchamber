import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/worktree-creation.js')));
const trace = [];
const request = { mode: 'existing', branchName: 'work', taskTitle: ' Task ', generatedBranchName: 'work', changeRequestSource: { id: 'one' } };
const source = { context: { provider: 'github', instance: 'github.com', accountId: 'account', primaryRemote: 'origin' },
  headRef: 'refs/heads/contribution', headSha: 'a'.repeat(40), classification: 'contributor-fork',
  sourceProject: { owner: 'Example' }, endpoint: 'https://github.com/example/repo.git', requestedRemoteName: 'origin' };
const git = {
  async validateWorktreeCreate(directory, input) { trace.push(input); return { ok: true }; },
  async getRepositoryRemoteUrls() { return []; },
  async createWorktree(directory, input, options) {
    trace.push(input);
    await options.hydrateCheckout({ directory, parentRemoteName: input.ensureRemoteName });
    return { branch: input.branchName };
  },
  async markGeneratedBranchName(...args) { trace.push(args); },
  async seedBranchTaskTitle(...args) { trace.push(args); },
};
const deps = {
  getGitLibraries: async () => git,
  resolveChangeRequestSource: async () => source,
  createHttpsCredentialReference(info) { trace.push(info); return 'test-reference'; },
  resolveSourceControlAccount: async () => ({ status: 'valid', credentialId: 'account', credentialRevision: 1, providerUserId: 'test' }),
  networkOperations: {
    async transferContributorHead(input) { trace.push(input.destinationRef); return { state: 'succeeded' }; },
    async hydrateBoundCheckout(input) { trace.push(input); },
  },
  worktreeBootstrapStore: { read: async () => null, write: async () => {} },
};
const service = api.createWorktreeCreation(deps);
assert.equal(api.hasClientContributorAuthority({}), undefined);
assert.equal(api.hasClientContributorAuthority({ changeRequestSource: null }), null);
await assert.rejects(service.create('dir', { contributorFork: false }), error =>
  error instanceof api.WorktreeCreationError && error.status === 400 && error.code === 'INVALID_CONTRIBUTOR_WORKTREE');
const plain = {};
assert.equal(await service.validationInput('dir', plain), plain);
trace.push(await service.validationInput('dir', request));
await service.create('dir', request);
assert.equal(trace[4].contributorTransferComplete, true);
source.context.provider = 'gerrit';
source.classification = 'same-repository';
source.headRef = 'refs/changes/03/103/2';
const change = await service.validationInput('dir', request);
assert.equal(change.branchName, 'change-103');
trace.push(change);
source.headRef = 'refs/changes/09/103/2';
await assert.rejects(service.validationInput('dir', request), { code: 'INVALID_REQUEST', status: 409 });
console.log(JSON.stringify(trace));
