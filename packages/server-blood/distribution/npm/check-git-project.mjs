import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-project-'));
try {
  const cwd = join(home, 'repo');
  Object.assign(process.env, { HOME: home, XDG_DATA_HOME: home, GIT_CONFIG_NOSYSTEM: '1', SSH_AUTH_SOCK: join(home, 'socket') });
  const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'one', '--allow-empty');
  const head = git('rev-parse', 'HEAD');
  git('branch', 'topic');
  git('remote', 'add', 'origin', cwd);
  git('update-ref', 'refs/remotes/origin/other', head);
  const preview = await api.previewWorktreeCreate(cwd, { worktreeName: 'refs/heads/alpha/ beta 23' });
  assert.deepEqual(preview, { name: 'alpha-beta-23', branch: 'openchamber/alpha-beta-23', path: join(home, 'opencode', 'worktree', head, 'alpha-beta-23') });
  assert.equal(await readFile(join(cwd, '.git/opencode'), 'utf8'), head);
  const results = [];
  for (const input of [
    { branchName: 'main', startRef: 'absent', ensureRemoteName: 'only', setUpstream: true },
    { mode: 'existing', existingBranch: 'refs/heads/topic' },
    { mode: 'existing', existingBranch: 'refs/remotes/origin/other', branchName: 'local', setUpstream: true },
    { mode: 'existing', existingBranch: 'topic', expectedRevision: '0'.repeat(40) },
    { mode: 'existing', contributorFork: true, ensureRemoteName: 'origin', ensureRemoteUrl: '/other', setUpstream: true },
    { mode: 'existing', existingBranch: 'remotes/origin/other', contributorFork: true, contributorTransferComplete: true,
      ensureRemoteName: 'origin', ensureRemoteUrl: cwd, expectedRevision: head },
  ]) results.push(await api.validateWorktreeCreate(cwd, input));
  assert.deepEqual(results.map(result => result.ok), [false, true, true, false, false, true]);
  assert.equal(results[0].errors[1].code, 'start_ref_not_found');
  assert.equal(results[4].errors[0].code, 'remote_name_collision');
  console.log(JSON.stringify(results).replaceAll(cwd, 'repo'));
} finally { await rm(home, { recursive: true, force: true }); }
