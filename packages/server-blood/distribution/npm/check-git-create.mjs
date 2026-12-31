import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-create-'));
try {
  const cwd = join(home, 'repo');
  Object.assign(process.env, { HOME: home, XDG_DATA_HOME: home, GIT_CONFIG_NOSYSTEM: '1', SSH_AUTH_SOCK: join(home, 'socket') });
  const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  await writeFile(join(cwd, 'tracked'), 'one');
  await writeFile(join(cwd, '.gitignore'), 'private/\n');
  git('add', 'tracked', '.gitignore');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'one');
  const head = git('rev-parse', 'HEAD');
  const trace = [];
  const run = async (name, input = {}, settings = {}) => {
    const result = await api.createWorktree(cwd, { worktreeName: name, branchName: name, ...input }, settings);
    assert.equal(result.bootstrapStatus.status, 'pending');
    assert.equal(result.head, input.returnAfterDirectoryCreated ? '' : head);
    await api.waitForActiveWorktreeBootstrap(result.path);
    const state = await api.getWorktreeBootstrapStatus(result.path);
    trace.push([name, result.branch, result.branchCreated, state.status, state.phase, state.errorCode]);
    assert.equal(await readFile(join(result.path, 'tracked'), 'utf8'), 'one');
    return { result, state };
  };
  const { writeProjectFiles } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/node-self/project-files.js')));
  const { runGitCommand } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/service.js')));
  const path = 'private/input';
  const content = Buffer.from('copied before startup').toString('base64');
  assert.deepEqual(await writeProjectFiles({ directory: cwd, files: [{ path, content, mode: 0o700 }] }, {
    git: runGitCommand, isIgnored: async (root, file) => (await runGitCommand(root, ['check-ignore', '--', file])).success,
  }), { written: [path], kept: [] });
  await writeFile(join(cwd, 'private/unlisted'), 'local only');
  const first = await run('one', { startCommand: 'cat private/input > proof' });
  assert.equal(first.state.status, 'ready');
  assert.equal(await readFile(join(first.result.path, 'proof'), 'utf8'), 'copied before startup');
  assert.equal((await stat(join(first.result.path, path))).mode & 0o777, 0o700);
  await assert.rejects(readFile(join(first.result.path, 'private/unlisted')), { code: 'ENOENT' });
  assert.equal(git('config', 'branch.one.gh-merge-base'), 'main');
  const quick = await run('quick', { returnAfterDirectoryCreated: true });
  assert.equal(quick.state.status, 'ready');
  git('branch', 'existing');
  await run('old', { mode: 'existing', existingBranch: 'existing' });
  const hydration = { status: 'failed', submodules: [], lfs: [{ status: 'failed', error: { code: 'TRANSPORT_FAILED', message: 'repair' } }] };
  const broken = await run('broken', {}, { hydrateCheckout: async input => {
    assert.equal(input.parentRemoteName, '');
    return hydration;
  } });
  assert.equal(broken.state.hydration, hydration);
  assert.equal(broken.state.error, 'repair');
  assert.equal((await api.completeWorktreeCheckoutHydration(broken.result.path)).status, 'ready');
  await run('custom', { createCommand: 'git worktree add -q "$WORKTREE_PATH" "$WORKTREE_BRANCH"' });
  await assert.rejects(api.createWorktree(cwd, { branchName: 'missing', worktreeName: 'missing', createCommand: 'exit 1' }),
    { code: 'WORKTREE_CREATE_COMMAND_FAILED' });
  assert.equal(git('branch', '--list', 'missing'), '');
  await assert.rejects(api.createWorktree(cwd, { contributorFork: true, mode: 'existing' }), { code: 'CONTRIBUTOR_MANAGED_TRANSFER_REQUIRED' });
  git('update-ref', 'refs/remotes/example/topic', head);
  const fork = await run('fork', {
    mode: 'existing', existingBranch: 'remotes/example/topic', expectedRevision: head, contributorFork: true,
    contributorTransferComplete: true, ensureRemoteName: 'example', ensureRemoteUrl: cwd, startCommand: 'touch forbidden',
  }, {
    contributorSource: { context: { provider: 'github', instance: 'github.com' }, sourceProject: { id: 'one' }, targetProject: { id: 'two' }, headRef: 'refs/heads/topic' },
    contributorProvenance: { async compareAndSwap(path, revision, record) {
      assert.equal(record.sourceSha, head);
      assert.equal(record.setupCommand, 'touch forbidden');
      return { revision: revision + 1 };
    } },
  });
  assert.equal(fork.result.provenance.revision, 1);
  await assert.rejects(readFile(join(fork.result.path, 'forbidden')), { code: 'ENOENT' });
  console.log(JSON.stringify(trace));
} finally { await rm(home, { recursive: true, force: true }); }
