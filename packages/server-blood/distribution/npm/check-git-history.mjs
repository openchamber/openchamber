import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const cwd = await mkdtemp(join(tmpdir(), 'git-history-'));
try {
  Object.assign(process.env, { HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(cwd, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  assert.deepEqual(await api.getLog(cwd), { all: [], latest: null, total: 0 });
  const put = (path, data) => writeFile(join(cwd, path), data);
  await put('text', 'base\n');
  git('add', '--all');
  git('commit', '-qm', 'one');
  git('checkout', '-qb', 'topic');
  await put('text', 'line one\nline two\n');
  git('commit', '-qam', 'two', '-m', 'details');
  const trace = [];
  for (const options of [{}, { all: true }, { from: 'main', to: 'topic' }, { file: 'text', to: 'topic', maxCount: 1 }]) {
    const log = await api.getLog(cwd, options);
    assert.equal(log.latest, log.all[0]);
    assert.equal(log.latest.insertions, 2);
    assert.equal(log.latest.deletions, 1);
    trace.push(log);
  }
  await assert.rejects(api.getLog(cwd, { to: 'absent' }), { code: 'revision_not_found' });
  await put('text', 'index\r\n');
  git('add', 'text');
  await put('text', 'working\r\n');
  await put('bin', Buffer.from([0, 1]));
  await put('icon.png', Buffer.from([0, 2]));
  await symlink('text', join(cwd, 'link'));
  for (const path of ['text', 'bin', 'icon.png', 'link']) trace.push(await api.getFileDiff(cwd, { path }));
  trace.push(await api.getFileDiff(cwd, { path: 'text', staged: true }));
  console.log(JSON.stringify(trace));
} finally { await rm(cwd, { recursive: true, force: true }); }
