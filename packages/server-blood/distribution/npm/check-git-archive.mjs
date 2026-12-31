import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-archive-'));
try {
  const cwd = join(home, 'repo');
  const work = join(home, 'tree');
  const source = join(home, 'source');
  const name = 'nested-ä';
  const child = join(work, name);
  Object.assign(process.env, { HOME: home, XDG_DATA_HOME: home, GIT_CONFIG_NOSYSTEM: '1', SSH_AUTH_SOCK: join(home, 'socket') });
  const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
  const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git(home, 'config', '--global', 'user.name', 'Test');
  git(home, 'config', '--global', 'user.email', 'test@example.invalid');
  for (const dir of [source, cwd]) {
    git(home, 'init', '-q', '-b', 'main', dir);
    await writeFile(join(dir, 'tracked'), 'original\n');
    git(dir, 'add', 'tracked');
    git(dir, 'commit', '-qm', 'one');
  }
  git(cwd, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, name);
  git(cwd, 'commit', '-qm', 'child');
  git(cwd, 'worktree', 'add', '-qb', 'topic', work);
  git(work, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '-q');
  git(child, 'checkout', '-qb', 'local');
  git(child, 'tag', 'local-tag');
  await writeFile(join(child, 'tracked'), 'stash\n');
  git(child, 'stash', 'push', '-qm', 'saved');
  for (const dir of [work, child]) {
    await writeFile(join(dir, 'tracked'), 'index\n');
    git(dir, 'add', 'tracked');
    await writeFile(join(dir, 'tracked'), 'files\n');
  }
  const id = 'save-1';
  await assert.rejects(api.archiveWorktree(cwd, { directory: cwd, id }), /primary workspace/);
  const archive = await api.archiveWorktree(cwd, { id, directory: work, title: 'Session', sessionIds: ['a', 'b'] });
  assert.equal(archive.branch, 'topic');
  assert.equal((await api.listWorktreeArchives(cwd))[0].id, id);
  git(cwd, 'worktree', 'add', '-q', work, 'topic');
  const restored = await api.restoreWorktreeArchive(work, { id });
  assert.equal(restored.conflicts, false);
  for (const dir of [work, child]) {
    assert.equal(git(dir, 'show', ':tracked'), 'index');
    assert.equal(await readFile(join(dir, 'tracked'), 'utf8'), 'files\n');
  }
  assert.equal(git(child, 'branch', '--show-current'), 'local');
  assert.equal(git(child, 'tag'), 'local-tag');
  assert.match(git(child, 'stash', 'list'), /saved/);
  assert.deepEqual(await api.listWorktreeArchives(cwd), []);
  await assert.rejects(api.restoreWorktreeArchive(work, { id }), { code: 'WORKTREE_ARCHIVE_NOT_FOUND' });
  console.log(JSON.stringify({ restored, sessions: archive.sessionIds, title: archive.title }));
} finally { await rm(home, { recursive: true, force: true }); }
