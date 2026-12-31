import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-remote-'));
const cwd = join(home, 'repo');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  await mkdir(cwd);
  Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(home, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const api = await load('index');
  const trace = [];
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('commit', '-qm', 'one', '--allow-empty');
  git('remote', 'add', 'origin', cwd);
  const ref = 'origin/main';
  const first = await api.refreshRemoteRef(cwd, ref);
  assert.equal(first.updated, true);
  assert.equal((await api.refreshRemoteRef(cwd, ref)).updated, false);
  git('remote', 'set-head', 'origin', 'main');
  git('branch', '--set-upstream-to=origin/main', 'main');
  trace.push(await api.createBranch(cwd, 'feature'));
  await writeFile(join(cwd, 'tracked'), 'first\n');
  git('add', 'tracked');
  git('commit', '-qm', 'two');
  const hash = git('rev-parse', 'HEAD');
  trace.push(await api.checkoutBranch(cwd, 'main'));
  trace.push(await api.cherryPick(cwd, hash));
  trace.push(await api.getUnpushedBranchCounts(cwd, ['main', 'main', '-unknown']));
  const summary = await api.getBranches(cwd);
  assert.equal(summary.defaultBranches.origin, 'main');
  trace.push(summary.all, await api.isBranchKeptOnWorktreeRemoval(cwd, 'main'));
  trace.push(await api.deleteBranch(cwd, 'feature'));
  trace.push(await api.revertCommit(cwd, hash));
  trace.push(await api.resolveBaseRefForLog(' feature ', async name => name.startsWith('refs/remotes/')));
  const { createWithPlannedRemote, authorityOf, hydrateFollowingPlannedRemotes } = await load('planned-remotes');
  const remote = { name: 'new', url: 'local' };
  const live = { repository: { repositoryId: 'repo', configRevision: 'old', remotes: [] }, revision: 1 };
  const plan = { ...live, repository: { ...live.repository, configRevision: 'next', remotes: [remote] } };
  const pinned = { authority: authorityOf(live), step: 0 };
  const token = {};
  const created = await createWithPlannedRemote({ directory: cwd, remote, serialize: true,
    readBinding: async (_, target) => target ? plan : live,
    async create(input) { trace.push(input); return token; } });
  assert.equal(created, token);
  const value = await hydrateFollowingPlannedRemotes(pinned, async authority => {
    trace.push(authority);
    if (authority === pinned.authority) throw Object.assign(new Error(), { code: 'STALE_BINDING' });
    return token;
  });
  assert.equal(value, token);
  console.log(JSON.stringify(trace));
} finally { await rm(home, { recursive: true, force: true }); }
