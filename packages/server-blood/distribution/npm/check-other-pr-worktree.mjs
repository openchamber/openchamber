import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root, primary, directory) {
  const load = name => import(pathToFileURL(resolve(root, `lib/pr-watch/${name}.js`)));
  const { cleanupMayArchive } = await load('worktree');
  const { registerPrWatchRoutes } = await load('routes');
  const calls = [];
  const options = {
    directory, provider: 'github', instance: 'github.com', head: { branch: 'test', repository: 'Owner/Test' },
    readSettings: async () => ({ mergedWorktreeCleanupEnabled: true, projects: [{ path: primary }] }),
    async readProviderRemote(path, provider, instance) {
      assert.equal(path, directory);
      calls.push([provider, instance]);
      return { remote: 'origin', sshUrl: null };
    },
  };
  assert.equal(await cleanupMayArchive({ ...options, directory: primary }), false);
  assert.equal(await cleanupMayArchive({ ...options, readSettings: async () => ({
    mergedWorktreeCleanupEnabled: true, projects: [{ path: primary }, { path: directory }],
  }) }), false);
  assert.deepEqual(calls, []);
  assert.equal(await cleanupMayArchive(options), true);
  assert.equal(await cleanupMayArchive({ ...options, instance: 'other.invalid' }), false);
  const handlers = new Map();
  const register = (key, handler) => handlers.set(key, handler);
  const snapshot = { watches: [] };
  const response = { status(code) { calls.push(code); return this; }, json(value) { calls.push(value); } };
  registerPrWatchRoutes({ get: register, delete: register }, {
    async load() { calls.push('loaded'); }, snapshot: () => snapshot,
    async unwatch(id, url) { calls.push([id, url]); throw Object.assign(new Error('missing'), { status: 404 }); },
  });
  await handlers.get('/api/pr-watch')({}, response);
  assert.equal(calls.at(-1), snapshot);
  await handlers.get('/api/pr-watch/sessions/:sessionID')({ params: { sessionID: 'ses1' }, query: { url: 'pr' } }, response);
  assert.deepEqual(calls.slice(-3), [['ses1', 'pr'], 404, { error: 'missing' }]);
  return calls;
}
const home = await mkdtemp(join(tmpdir(), 'pr-watch-'));
const primary = join(home, 'primary');
const directory = join(home, 'linked');
const git = (...args) => execFileSync('git', args, { cwd: home, stdio: 'pipe' });
try {
  git('init', '-b', 'main', primary);
  git('-C', primary, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '--allow-empty', '-m', 'base');
  git('-C', primary, 'remote', 'add', 'origin', 'https://github.com/owner/test.git');
  git('-C', primary, 'worktree', 'add', '-b', 'test', directory);
  assert.deepEqual(await exercise(process.argv[3], primary, directory), await exercise(process.argv[2], primary, directory));
} finally { await rm(home, { recursive: true, force: true }); }
console.log('PR routes, error status, linked checkout, registered projects and host mismatch match');
