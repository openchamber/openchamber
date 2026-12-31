import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-population-'));
const root = join(home, 'repo');
const cwd = join(home, 'checkout');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  Object.assign(process.env, { HOME: home, TMPDIR: home, GIT_CONFIG_NOSYSTEM: '1', SSH_AUTH_SOCK: join(home, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  const api = await load('index');
  const module = await load('worktree-population-recovery');
  assert.equal(api.configureWorktreeObjectTransfer, module.configureWorktreeObjectTransfer);
  const source = { GIT_CONFIG_COUNT: '1', git_trace: '1', GIT_ASKPASS: 'ask', PATH: 'bin', git_allow_protocol: 'file' };
  const env = await module.buildWorktreeNoNetworkEnv(root, async () => source);
  assert.equal(env.GIT_ALLOW_PROTOCOL, '');
  assert.equal(env.git_trace, undefined);
  assert.equal(source.git_trace, '1');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  await writeFile(join(root, 'file'), 'content\n');
  git('add', 'file');
  git('commit', '-qm', 'one');
  git('worktree', 'add', '--no-checkout', '-qb', 'topic', cwd);
  const failed = { status: 'failed', phase: 'directory-created', errorCode: 'TRANSPORT_FAILED', updatedAt: 123 };
  const ready = { status: 'ready', phase: 'git-ready', updatedAt: 124 };
  const state = new Map([[cwd, failed]]);
  let releases = 0;
  const deps = { runGitCommand: api.runGitCommand, buildGitEnv: api.buildGitEnv, gitProbeTimeoutMs: 10000,
    toCanonicalBootstrapStateKey: realpath, hasActiveWorktreeBootstrap: async () => false, isRolledBackAttemptFailure: () => false,
    worktreeBootstrapState: state, createReadyState: () => ready, disposeInstance: async () => { releases++; } };
  assert.equal(await module.inspectWorktreeCheckoutPhase(cwd, deps), 'directory-created');
  const lock = git('-C', cwd, 'rev-parse', '--git-path', 'index.lock');
  await writeFile(resolve(cwd, lock), '');
  await api.populateWorktreeWithLockRecovery(cwd);
  assert.equal(await readFile(join(cwd, 'file'), 'utf8'), 'content\n');
  assert.equal(await module.inspectWorktreeCheckoutPhase(cwd, deps), 'git-ready');
  await module.recordCheckoutFailure(cwd, failed.updatedAt, false);
  const store = { recoverFailure: async (key, previous, next) => {
    assert.equal(key, cwd);
    assert.equal(previous, failed);
    return next;
  } };
  const retry = () => module.recoverRepairedWorktreeFailure(cwd, failed, store, deps);
  const recovered = await Promise.all([retry(), retry()]);
  assert.equal(releases, 1);
  assert.equal(recovered[0], ready);
  assert.equal(state.get(cwd), ready);
  const oid = 'a'.repeat(40);
  let present = false;
  const transfer = async request => {
    await request.confirm();
    assert.deepEqual(request.objectIds, [oid]);
    present = true;
    return { state: 'succeeded' };
  };
  api.configureWorktreeObjectTransfer(transfer);
  await module.acquireMissingWorktreeObjects(cwd, { buildGitEnv: async () => ({}), runGitCommand: async (_, args) => {
    if (args[0] === 'rev-list') return { success: true, stdout: present ? '' : `?${oid}\n?${oid}\n` };
    if (args.at(-1).includes('partialclone')) return { success: true, stdout:
      'remote.origin.promisor\ntrue\0remote.origin.url\nhttps://example.invalid/repo\0' };
    return { success: false, exitCode: 1, stdout: '' };
  } });
  assert.equal(present, true);
  api.configureWorktreeObjectTransfer(null);
  console.log(JSON.stringify({ env, recovered, releases }));
} finally { await rm(home, { recursive: true, force: true }); }
