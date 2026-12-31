import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-status-'));
const cwd = join(home, 'repo');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  await mkdir(cwd);
  Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(cwd, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const service = await load('service');
  const index = await load('index');
  assert.equal(service.getStatus, index.getStatus);
  const trace = [];
  await assert.rejects(service.getStatus(cwd), /not a git repository/);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  await writeFile(join(cwd, 'before'), 'a\n');
  git('add', 'before');
  trace.push(await service.getStatus(cwd));
  git('commit', '-qm', 'one');
  git('checkout', '-qb', 'topic', 'main');
  git('mv', 'before', 'after');
  await writeFile(join(cwd, 'after'), 'b\nc\n');
  const sub = join(cwd, 'nested');
  await mkdir(sub);
  for (const [file, data] of [['二', 'one\r\ntwo'], ['empty', ''], ['binary', Buffer.from([0, 1])]]) {
    await writeFile(join(sub, file), data);
  }
  const status = await service.getStatus(sub);
  assert.equal(status.diffStats.working['nested/二'].insertions, 2);
  assert.equal(status.files.find(item => item.path === 'after').previousPath, 'before');
  trace.push(status, await service.getStatus(cwd, { mode: 'light' }));
  git('commit', '-qam', 'two');
  const base = await service.getBranchBase(cwd, 'topic');
  assert.equal(base.base, 'main');
  trace.push(base, await service.getStatus(cwd));
  const log = 'branch: Created from main';
  assert.equal(index.parseBranchCreationSource(log), 'main');
  assert.equal(index.parseBranchCreationSource(`rebase (finish): topic onto 1234567\n${log}`), null);
  const { findRestackedParent } = await load('branch-restack');
  const fake = { async raw(args) {
    assert.equal(this, fake);
    if (args[0] === 'reflog') return 'rebase (finish): topic onto 1234567';
    if (args[0] === 'rev-parse') return '1234567';
    if (args[0] === 'for-each-ref') return 'refs/heads/base\x001234567\nrefs/remotes/origin/base\x001234567';
    return '';
  } };
  assert.equal(await findRestackedParent(fake, 'topic', []), 'base');
  console.log(JSON.stringify(trace));
} finally {
  await rm(home, { recursive: true, force: true });
}
