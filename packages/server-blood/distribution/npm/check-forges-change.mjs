import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { runGit, readBranchTip, readBranchChangeIds, addChangeIdToHead } = await load('source-control/change-id');
const { readLocalRevision, readUpstreamBranch } = await load('gerrit/local-revision');
const directory = await mkdtemp(join(tmpdir(), 'forge-change-'));
const date = '2024-01-01T10:00:00Z';
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
});
const git = (...args) => runGit(directory, args);
try {
  await git('init', '-b', 'main');
  await writeFile(join(directory, 'file'), 'hello');
  await git('add', 'file');
  await git('commit', '-m', 'Initial');
  const first = await readBranchTip(directory, 'main');
  assert.match(first, /^[a-f0-9]{40}$/);
  assert.equal(await readBranchTip(directory, '..'), null);
  await assert.rejects(readBranchChangeIds(directory, '-bad'), { status: 400 });
  await assert.rejects(readBranchChangeIds(directory, 'missing'), { status: 404 });
  await assert.rejects(addChangeIdToHead(directory, '0'.repeat(40)), { code: 'STALE_HEAD' });
  await writeFile(join(directory, 'file'), 'dirty');
  await assert.rejects(addChangeIdToHead(directory, first), { code: 'DIRTY_WORKTREE' });
  await writeFile(join(directory, 'file'), 'hello');
  const updated = await addChangeIdToHead(directory, first.toUpperCase());
  assert.notEqual(updated.sha, first);
  assert.equal(updated.branch, 'main');
  assert.match(updated.changeId, /^I[a-f0-9]{40}$/);
  assert.deepEqual(await readLocalRevision(directory, 'main'), { sha: updated.sha, changeId: updated.changeId });
  await assert.rejects(addChangeIdToHead(directory, updated.sha), { code: 'CHANGE_ID_PRESENT' });
  const calls = [];
  const upstream = await readUpstreamBranch(directory, 'main', 'origin', { git: async (cwd, args) => {
    assert.equal(cwd, directory);
    calls.push(args);
    return calls.length === 1 ? 'origin\n' : 'refs/remotes/origin/other\n';
  } });
  assert.equal(upstream, 'other');
  console.log(JSON.stringify({ first, updated, calls }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
