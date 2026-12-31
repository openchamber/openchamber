import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const cwd = await mkdtemp(join(tmpdir(), 'git-annotation-'));
const tree = `${cwd}-linked`;
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  Object.assign(process.env, { HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(cwd, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const api = await load('index');
  const tasks = await load('task-title-session');
  assert.equal(api.setLinkedTaskTitle, tasks.setLinkedTaskTitle);
  assert.equal(api.getBlame, (await load('blame')).getBlame);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Андрій');
  git('config', 'user.email', 'test@example.invalid');
  const file = 'f[1]';
  await writeFile(join(cwd, file), 'one\ntwo\nthree\n');
  git('add', '--all');
  git('commit', '-qm', 'текст');
  await writeFile(join(cwd, file), 'one\nзміна\nthree\n');
  const blame = await api.getBlame(cwd, file);
  assert.deepEqual(blame.lines, [0, -1, 0]);
  assert.equal(blame.commits[0].author, 'Андрій');
  await symlink(file, join(cwd, 'link'));
  await assert.rejects(api.getBlame(cwd, 'link'), { code: 'path_not_found' });
  await writeFile(join(cwd, 'extra'), 'x');
  assert.equal((await api.getBlame(cwd, 'extra')).kind, 'untracked');
  await writeFile(join(cwd, 'extra'), '\n'.repeat(50001));
  assert.equal((await api.getBlame(cwd, 'extra')).kind, 'too-large');
  git('worktree', 'add', '-q', '-b', 'topic', tree);
  await api.setLinkedTaskTitle(tree, { title: 'Topic title', by: 'agent', session: 'a' });
  assert.equal(await tasks.followSessionTaskTitle(tree, 'b', 'Wrong'), null);
  const updated = await tasks.followSessionTaskTitle(tree, 'a', 'New title');
  assert.equal(updated.title, 'New title');
  await api.setLinkedTaskTitle(tree, { title: 'Manual', by: 'user' });
  assert.equal(await tasks.followSessionTaskTitle(tree, 'a', 'Overwrite'), null);
  console.log(JSON.stringify({ blame, updated }));
} finally {
  await rm(tree, { recursive: true, force: true });
  await rm(cwd, { recursive: true, force: true });
}
