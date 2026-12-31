import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';

export async function proveTransfer({ request, project, id, directory, exec }) {
  const git = (...args) => execFileSync('/usr/bin/git', args, {
    cwd: project, encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
  const inside = script => exec('/bin/sh', '-ec', `cd "$1"\n${script}`, 'sh', directory);
  const apply = body => request(`/api/openchamber/spaces/${id}/apply`, body);
  const changes = () => apply({ as: 'changes' });
  const ref = `refs/openchamber/spaces/${id}`;
  const head = git('rev-parse', 'HEAD');
  const index = readFileSync(`${project}/.git/index`);
  assert.equal(git('rev-parse', `${ref}/start`), head);
  assert.equal(inside('git rev-parse HEAD'), head);
  assert.equal(inside('git remote'), '');
  await assert.rejects(apply({ as: 'branch', branch: '-invalid' }), /400 .*new branch/);
  assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/heads'), 'refs/heads/main');
  inside(`printf 'agent\\n' >hello
    git add hello
    git -c user.name=Proof -c user.email=proof@example.invalid commit -qm agent
    printf 'draft\\n' >draft
    chmod +x draft`);
  const agent = inside('git rev-parse HEAD');
  const preview = await apply();
  assert.equal(preview.changedPaths, 2);
  assert.equal(preview.newPaths, 2);
  assert.equal(preview.changesRoute, 'open');
  assert.equal(preview.lastApplied, null);
  assert.equal(preview.result, git('rev-parse', `${ref}/result`));
  assert.equal(readFileSync(`${project}/hello`, 'utf8'), 'from-host\n');
  assert.ok(!existsSync(`${project}/draft`));
  const first = await changes();
  assert.equal(first.applied.appliedPaths, 2);
  assert.equal(first.applied.remembered, true);
  assert.equal(first.brought.result, git('rev-parse', `${ref}/applied`));
  assert.equal(readFileSync(`${project}/hello`, 'utf8'), 'agent\n');
  assert.equal(readFileSync(`${project}/draft`, 'utf8'), 'draft\n');
  assert.equal(git('ls-tree', first.brought.result, 'draft').split(' ')[0], '100755');
  assert.equal((await changes()).applied.status, 'nothing_to_apply');
  writeFileSync(`${project}/hello`, 'local edit\n');
  inside(`printf 'next\\n' >draft`);
  assert.equal((await changes()).applied.appliedPaths, 1);
  assert.equal(readFileSync(`${project}/hello`, 'utf8'), 'local edit\n');
  assert.equal(readFileSync(`${project}/draft`, 'utf8'), 'next\n');
  console.log('Transfer preview, committed and uncommitted changes, no-op and incremental apply passed');

  writeFileSync(`${project}/hello`, 'from-host\n');
  rmSync(`${project}/draft`);
  assert.equal((await changes()).applied.appliedPaths, 2);
  assert.equal(readFileSync(`${project}/hello`, 'utf8'), 'agent\n');
  const applied = git('rev-parse', `${ref}/applied`);
  const outside = `${project}/../outside`;
  writeFileSync(outside, 'private\n');
  symlinkSync('..', `${project}/linked`);
  inside(`mkdir linked; printf 'space\\n' >linked/outside; printf 'later\\n' >draft`);
  await assert.rejects(changes(), /409 .*link/);
  assert.equal(readFileSync(outside, 'utf8'), 'private\n');
  assert.equal(readFileSync(`${project}/draft`, 'utf8'), 'next\n');
  rmSync(`${project}/linked`);
  const closed = await apply();
  assert.equal(closed.changesRoute, 'closed');
  assert.equal(closed.lastApplied, applied);
  assert.equal(closed.newPaths, 2);
  await assert.rejects(changes(), /409 .*no longer/);
  const branch = 'proof/result';
  const published = await apply({ as: 'branch', branch });
  assert.equal(published.applied.branch, branch);
  assert.equal(published.applied.commit, git('rev-parse', branch));
  assert.equal(git('rev-parse', `${branch}^`), agent);
  assert.equal(git('show', `${branch}:draft`), 'later');
  assert.equal(git('show', `${branch}:linked/outside`), 'space');
  inside('echo extra >extra');
  const saved = git('rev-parse', branch);
  await assert.rejects(apply({ as: 'branch', branch }), /409 .*already exists/);
  assert.equal(git('rev-parse', branch), saved);
  assert.equal(git('rev-parse', `${ref}/applied`), applied);
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.deepEqual(readFileSync(`${project}/.git/index`), index);
  console.log('Discard and reapply, link refusal, permanent closure and branch fallback passed');
}
