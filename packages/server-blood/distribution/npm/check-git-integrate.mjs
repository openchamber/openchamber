import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-integrate-'));
const cwd = join(home, 'repo');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
try {
  await mkdir(cwd);
  Object.assign(process.env, { HOME: home, TMPDIR: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', GIT_EDITOR: 'true', SSH_AUTH_SOCK: join(home, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const api = await load('index');
  const trace = [];
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  const commit = async text => {
    await writeFile(join(cwd, 'file'), `${text}\n`);
    git('add', 'file');
    git('commit', '-qm', text);
  };
  await commit('base');
  git('checkout', '-qb', 'topic');
  await commit('topic');
  git('checkout', '-q', 'main');
  const input = { repoRoot: cwd, sourceBranch: 'topic', targetBranch: 'main' };
  await assert.rejects(api.computeIntegratePlan({ ...input, targetBranch: '-bad' }), /Invalid targetBranch/);
  const plan = await api.computeIntegratePlan(input);
  assert.equal(plan.commits.length, 1);
  trace.push(await api.integrateWorktreeCommits(plan));
  assert.equal(git('show', 'HEAD:file'), 'topic');
  git('checkout', '-q', 'topic');
  await commit('next');
  git('checkout', '-q', 'main');
  await commit('other');
  const conflict = await api.computeIntegratePlan(input);
  const first = await api.integrateWorktreeCommits(conflict);
  assert.equal(first.kind, 'conflict');
  assert.deepEqual(first.details.unmergedFiles, ['file']);
  const revision = first.state.revision;
  assert.equal((await api.continueIntegrate({ ...first.state, revision: revision + 1 })).reason, 'changed');
  assert.equal((await api.integrateWorktreeCommits(conflict)).reason, 'alreadyOpen');
  assert.equal((await api.listIntegrateConflicts(cwd)).length, 1);
  trace.push(await api.abortIntegrate(first.state));
  assert.equal((await api.abortIntegrate(first.state)).kind, 'gone');
  const second = await api.integrateWorktreeCommits(conflict);
  const tmp = second.state.tempWorktreePath;
  await writeFile(join(tmp, 'file'), 'resolved\n');
  git('-C', tmp, 'add', 'file');
  trace.push(await api.continueIntegrate(second.state));
  assert.equal(git('show', 'HEAD:file'), 'resolved');
  assert.equal((await api.listIntegrateConflicts(cwd)).length, 0);
  const sessions = await load('integrate-sessions');
  let page = 0;
  const session = {
    async list(query, { signal }) {
      assert.equal(this, session);
      assert.ok(signal instanceof AbortSignal);
      trace.push(query);
      return { data: page++ ? [] : [{ id: 'id', location: { directory: '/old/sub' } }], cursor: {} };
    },
    async active() { return {}; },
    async move(input) { trace.push(input); },
  };
  sessions.configureIntegrateSessions({ client: () => ({ session }), listProjects: async () => [] });
  trace.push(await sessions.moveSessionsOut(['/old'], async path => `/new/${path}`, async () => {}));
  sessions.configureIntegrateSessions(null);
  console.log(JSON.stringify(trace));
} finally { await rm(home, { recursive: true, force: true }); }
