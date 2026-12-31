import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/${name}.js`);
const { createStatusBoard } = await load('status');
const { createSyncScheduler } = await load('scheduler');
let clock = 600000;
const now = () => clock;
const board = createStatusBoard(['plans', 'settings'], now);
const error = { code: 'offline', message: 'offline', at: clock };
board.set('plans', { state: 'error', error, lastSyncedAt: 12 });
board.set('settings', { state: 'syncing', lastSyncedAt: 15 });
const before = board.snapshot();
assert.equal(before.state, 'syncing');
assert.equal(before.lastSyncedAt, 15);
board.set('plans', { state: 'syncing' });
assert.equal(board.snapshot().namespaces.plans.error, error);
assert.equal(before.namespaces.plans.state, 'error');
assert.deepEqual(board.namespacesIn('syncing'), ['plans', 'settings']);
const calls = [];
let timer;
const scheduler = createSyncScheduler({
  now, isIdle: () => true,
  adapters: [{ namespace: 'plans', upload: { mode: 'idle', maxWaitMs: 120000 } },
    { namespace: 'settings', upload: { mode: 'debounce', ms: 500 } }],
  schedule(callback, ms) {
    timer = { callback, ms };
    return () => { timer = undefined; };
  },
  engine: {
    status: board.snapshot,
    async syncNamespace(name, mode) { calls.push([clock, name, mode]); },
  },
});
async function tick(ms) {
  assert.equal(timer.ms, ms);
  clock += ms;
  timer.callback();
  await new Promise(resolve => setImmediate(resolve));
}
scheduler.start();
await tick(0);
await tick(5000);
board.set('plans', { state: 'idle' });
await tick(10000);
assert.equal(calls.length, 6);
scheduler.markDirty('plans');
scheduler.markDirty('settings');
await tick(500);
await tick(15000);
await tick(15000);
await tick(14500);
assert.deepEqual(calls.at(-1), [660000, 'plans', 'full']);
scheduler.requestPull('plans');
await tick(0);
assert.equal(calls.at(-1)[2], 'pull-only');
scheduler.markDirty('settings', { origin: 'user' });
await tick(0);
scheduler.stop();
assert.equal(timer, undefined);
console.log(JSON.stringify({ calls, before, after: board.snapshot() }));
