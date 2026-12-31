import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/provider-read-cache/index.js');
const { createProviderReadCache } = await import(pathToFileURL(file));
let now = 0;
const refreshes = [];
const cache = createProviderReadCache({ now: () => now, sourceControlProviderIds: ['github'],
  trackers: { list: () => ['linear'] }, onItemRefresh: (...args) => refreshes.push(args) });
const gh = '/api/source-control/github';
function run(url, method = 'GET') {
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200, next: 0, status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  cache.middleware({ path: url.split('?')[0], originalUrl: url, method }, res, () => res.next++);
  return res;
}
const path = `${gh}/issues/get?number=5&repo=repo`;
const one = run(path);
const two = run(`${gh}/issues/get?repo=repo&number=5`);
assert.equal(two.next, 0);
const body = { ok: true };
one.json(body);
await Promise.resolve();
assert.equal(two.body, body);
assert.equal(run(path).body, body);
now = 15000;
const stale = run(path);
assert.equal(stale.next, 1);
run(`${gh}/read-cache/refresh?scope=item&number=5`, 'POST');
const fresh = run(path);
assert.equal(fresh.next, 1);
stale.json(body);
fresh.json({ connected: false });
assert.equal(run(path).next, 1);
const item = '/api/linear/issues/get?identifier=AB-1';
run(item).json({ issue: { identifier: 'AB-1' } });
run('/api/tracker/linear/read-cache/refresh?scope=item&identifier=ab-1', 'POST');
assert.equal(run(item).next, 1);
assert.deepEqual(refreshes, [['github', { owner: '', repo: '', number: 5 }], ['linear', { identifier: 'AB-1' }]]);
const closed = run(`${gh}/references`);
const waiting = run(`${gh}/references`);
closed.emit('close');
await Promise.resolve();
assert.equal(waiting.next, 1);
console.log('Provider cache response identity, in-flight invalidation, completion, expiry and tracker refresh passed.');
