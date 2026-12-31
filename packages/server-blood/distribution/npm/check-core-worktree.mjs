import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const { linkedWorktreeOf, createWorkNamer } = await load('openchamber-sessions/work-naming');
const input = await load('openchamber-sessions/worktree-input');
const { createWorktreeBootstrapWaiter } = await load('openchamber-sessions/worktree-bootstrap-wait');
const { createStartDirectoryResolver } = await load('openchamber-sessions/worktree-start-directory');
const api = await load('opencode/directory-canonicalization');
const tree = [{ path: '/root' }, { path: '/root/a' }, { path: '/root/a/b/' }];
assert.equal(linkedWorktreeOf('/root/a/b/c', tree), '/root/a/b/');
assert.equal(linkedWorktreeOf('/root/also', tree), null);
const order = [];
const namer = createWorkNamer({
  getSession: async id => ({ id, directory: '/root/a', title: 'old' }),
  listWorktrees: async () => tree, readPlaceholderBranch: async () => 'placeholder',
  renamePlaceholderBranch: async (_, to) => { order.push(to); return { from: 'placeholder', to }; },
  setWorktreeTaskTitle: async (_, { title }) => { order.push(title); return { title, applied: true }; },
  createError: (message, status) => Object.assign(new Error(message), { status }),
});
const request = { sessionId: 's', title: ' First line\nSecond' };
await assert.rejects(namer.name(request), { status: 400, message: /placeholder/ });
assert.deepEqual(order, []);
assert.equal((await namer.name({ ...request, branch: 'fix/branch' })).branchRenamed, true);
assert.deepEqual(order, ['fix/branch', 'First line']);
const fields = { name: ' dir ', existingBranch: ' main ' };
assert.equal(input.worktreeFields({ worktree: fields }), fields);
assert.throws(() => input.resolvePullRequestInput({ pullRequest: 42, worktree: fields }), /existingBranch/);
assert.deepEqual(input.resolvePullRequestInput({ pullRequest: 4, worktree: { name: ' dir ' } }), { number: 4, name: 'dir' });
assert.deepEqual(await input.resolveWorktreeInputIn({ worktree: fields, setUpstream: false }, '/root'), {
  mode: 'existing', name: 'dir', existingBranch: 'main', setUpstream: false,
});
const wait = (status, promise) => createWorktreeBootstrapWaiter({
  bootstrapTimeoutMs: 1, setupTimeoutMs: 1, disposeWorktreeInstance: async () => order.push('disposed'),
  getWorktreeBootstrapStatus: async () => status, waitForActiveWorktreeBootstrap: () => promise,
})({ directory: '/root', bootstrapStore: {} });
assert.deepEqual(await wait({ status: 'pending', phase: 'git-ready' }, Promise.withResolvers().promise), { setupStillRunning: true });
await assert.rejects(wait({ status: 'failed', error: 'checkout' }, Promise.resolve()), /bootstrap failed: checkout/);
const canonicalize = async directory => '/real' + directory;
const body = { location: { directory: '/chats/1' }, permissions: [] };
assert.equal(await api.canonicalizeCreateBodyDirectory(body, canonicalize, '/chats'), body);
const next = await api.canonicalizeCreateBodyDirectory(body, canonicalize, '/other');
assert.equal(next.permissions, body.permissions);
assert.equal(next.location.directory, '/real/chats/1');
const moved = [];
const count = await api.relocateSessionsFromDriveTargets({
  projects: ['/root', '/other'], platform: 'win32', resolve: async p => p,
  resolveTarget: async p => p === '/root' ? '/network' : '/network/deep', checkDirectory: async () => 'reachable',
  client: { session: {
    list: async () => ({ cursor: {}, data: ['a', 'b'].map(id => ({ id, location: { directory: '/network/deep/folder' } })) }),
    active: async () => ({ a: true }), move: async move => moved.push(move),
  } },
});
assert.equal(count, 1);
assert.deepEqual(moved, [{ sessionID: 'b', directory: '/other/folder' }]);
const start = createStartDirectoryResolver({
  getSessionDirectoryCanonicalizer: () => canonicalize,
  resolveWorktreeTopLevel: async () => ({ prefix: '../escape' }),
  validateWorktreeDirectory: async () => ({ valid: true, insideWorktreeRoot: false }),
});
assert.deepEqual(await start({ projectPath: '/repo', worktreeRoot: '/work' }), { directory: '/real/work', fallback: 'missing' });
console.log('worktree naming order, inputs, bootstrap, drive relocation, directory identity and fallback passed');
