import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-merge-'));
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
  async function change(text) {
    await writeFile(join(cwd, 'file'), `${text}\n`);
    git('add', 'file');
  }
  for (const name of ['base', 'topic', 'main']) {
    if (name === 'topic') git('checkout', '-qb', name);
    if (name === 'main') git('checkout', '-q', name);
    await change(name);
    git('commit', '-qm', name);
  }
  const start = () => api.merge(cwd, { branch: 'topic' });
  assert.deepEqual((await start()).conflictFiles, ['file']);
  const details = await api.getConflictDetails(cwd);
  trace.push(details.operation, details.unmergedFiles, details.statusPorcelain, (await api.getStatus(cwd)).mergeInProgress);
  assert.equal((await api.continueMerge(cwd)).conflict, true);
  trace.push(await api.abortMerge(cwd));
  git('checkout', '-q', 'topic');
  const rebase = () => api.rebase(cwd, { onto: 'main' });
  assert.equal((await rebase()).conflict, true);
  trace.push((await api.getConflictDetails(cwd)).operation, (await api.getStatus(cwd)).rebaseInProgress);
  trace.push(await api.abortRebase(cwd));
  await rebase();
  await change('resolved');
  trace.push(await api.continueRebase(cwd));
  assert.equal(git('config', 'branch.topic.gh-merge-base'), 'main');
  const { registerGitIndexWriteRoutes } = await load('index-write-routes');
  const routes = new Map();
  const result = {};
  const settle = registerGitIndexWriteRoutes({ post: (path, handler) => routes.set(path, handler) }, async () => ({
    async commit(directory, message, options) { trace.push(directory, message, options); return result; },
  }));
  const request = routes.get('/api/git/commit')({ query: { directory: ' repo ' }, body: { message: 'text', files: ['file'] } },
    { json(data) { assert.equal(data, result); } });
  const writes = await settle('repo');
  assert.equal(writes[0].value, result);
  await request;
  assert.deepEqual(await settle('repo'), []);
  const { requestedRevertScopeSchema, resolveRevertScope, unstageForRevert } = await load('revert-scope');
  const raw = async args => { trace.push(args); if (args[0] === 'restore') throw new Error('old git'); return 'conflict'; };
  trace.push(requestedRevertScopeSchema.parse(null), await resolveRevertScope({ raw }, 'file', 'file', 'unstaged'));
  await unstageForRevert({ raw }, 'file');
  console.log(JSON.stringify(trace));
} finally { await rm(home, { recursive: true, force: true }); }
