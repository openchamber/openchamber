import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-snapshot-'));
const cwd = join(home, 'repo');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  Object.assign(process.env, { HOME: home, TMPDIR: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(home, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  const api = await load('index');
  const { createWorktreeSnapshots } = await load('worktree-snapshot');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  const put = text => writeFile(join(cwd, 'file'), text);
  await put('base\n');
  git('add', 'file');
  git('commit', '-qm', 'one');
  await put('index\n');
  git('add', 'file');
  const index = git('write-tree');
  await put('worktree\n');
  const ref = 'refs/openchamber/runs/one/step';
  await assert.rejects(api.snapshotWorktree(cwd, { ref: 'refs/heads/main' }), /Invalid snapshot ref/);
  await api.snapshotWorktree(cwd, { ref });
  assert.equal(git('show', `${ref}:file`), 'worktree');
  assert.equal((await api.validateWorktreeDirectory(cwd, home)).insideWorktreeRoot, true);
  const runGit = api.runGitCommand;
  const snapshots = createWorktreeSnapshots({ runGit, gitEnv: api.buildGitEnv, commitEnv: api.buildGitEnv });
  const state = await snapshots.readState(cwd);
  assert.equal(state.staged, index);
  const sha = await snapshots.commit(cwd, state, 'archive');
  assert.equal(git('show', `${sha}^2:file`), 'index');
  assert.equal(git('write-tree'), index);
  git('reset', '--hard', '-q');
  const applied = await snapshots.applyWithStaged(cwd, { head: state.head, commit: sha }, `${sha}^2`, await api.buildGitEnv(cwd));
  assert.equal(applied, true);
  assert.equal(git('write-tree'), index);
  const { createSubmoduleWorkReader } = await load('worktree-submodule-work');
  const work = createSubmoduleWorkReader(runGit);
  assert.equal((await work(cwd)).present, false);
  const sub = join(home, 'sub');
  execFileSync('git', ['clone', '-q', cwd, sub]);
  git('-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'module');
  await writeFile(join(cwd, 'module/file'), 'local\n');
  const dirty = await work(cwd);
  assert.deepEqual(dirty.uncommitted, ['module']);
  const { createGitWorktreeRemoval } = await load('worktree-git-removal');
  const remove = createGitWorktreeRemoval({
    runGit: (path, args, options) => args.includes('remove') ? Promise.resolve({ success: false, exitCode: 128 }) : runGit(path, args, options),
    assertReachable: async () => {}, isRegistered: async () => true,
  });
  await assert.rejects(remove(home, cwd, cwd, async () => {}, true), /Uncommitted changes in module would be lost/);
  console.log(JSON.stringify({ state, applied, dirty }));
} finally { await rm(home, { recursive: true, force: true }); }
