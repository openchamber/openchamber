import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const layout = await load('git/status-layout');
const observations = [];
for (const raw of ['## No commits yet on main\0?? new\0', '## topic...origin/topic [ahead 3, behind 2]\0R  after\0before\0UU conflict\0 M file\0']) {
  const git = { async raw(args) { assert.equal(this, git); observations.push(args); return raw; } };
  observations.push(await layout.readPorcelainStatus(git));
}
const good = { exitCode: 1, success: false, stdout: '.git\n/repo\n/a\n/b\n/c\n/d\n' };
const combined = await layout.runRepositoryProbe(async () => good, true);
assert.ok(combined.statusLayout.unborn && combined.result.success);
assert.equal(good.success, false);
const fallback = { success: true };
const separate = await layout.runRepositoryProbe(async args => args.length === 3 ? fallback : { stdout: 'partial' }, true);
assert.equal(separate.result, fallback);
await assert.rejects(layout.rejectNoWorkTree(async () => ({ success: true, stdout: 'false' }), new Error()), layout.NoWorkTreeError);
const { registerGitStatusBatchRoute } = await load('git/status-batch');
let handler;
const app = { post(path, fn) { assert.equal(this, app); observations.push(path); handler = fn; } };
let blocked = true;
const response = Object.assign(new EventEmitter(), {
  setHeader(key, value) { observations.push([key, value]); },
  flushHeaders() {}, write(data) { observations.push(JSON.parse(data)); return !blocked; },
  end() { observations.push('end'); },
});
registerGitStatusBatchRoute(app, async (path, mode) => {
  assert.equal(mode, 'light');
  if (path === 'bad') throw Object.assign(new Error('failed'), { code: 'TEST' });
  return { isGitRepository: false };
});
const stream = handler({ body: { directories: [' a ', 'a', 'bad'], mode: 'light' } }, response);
await new Promise(done => setImmediate(done));
assert.equal(response.listenerCount('drain'), 2);
blocked = false;
response.emit('drain');
await stream;
assert.equal(response.listenerCount('close'), 0);
const { createChangeRequestStatusCache } = await load('source-control/status-cache');
let time = 0;
const cache = createChangeRequestStatusCache({ ttlMs: 3, now: () => time });
const ctx = { branch: 'a', repositoryId: 'repo' };
const token = cache.begin();
const stored = cache.store(ctx, { status: 1 });
assert.equal(cache.fresh(ctx), stored);
time = 3;
assert.equal(cache.fresh(ctx), null);
assert.equal(cache.last(ctx), stored);
cache.invalidate({ branch: 'a' });
cache.store(ctx, { status: 2 }, token);
assert.equal(cache.last(ctx), null);
const { readProjects } = await load('git/project-batch');
const items = await readProjects(['/tmp', '/'], async directory => {
  if (directory === '/') throw new Error('one failed');
  return stored;
}, (directory, message) => ({ directory, message }));
assert.equal(items[0], stored);
observations.push(items);
console.log(JSON.stringify(observations));
