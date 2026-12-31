import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-index/${name}.js`)));
const { createSessionIndex } = await load('index');
const { createSessionIndexRuntime } = await load('runtime');
const page = Promise.withResolvers();
const reads = [];
const index = createSessionIndex({
  listPage: () => page.promise,
  getSession: async id => { reads.push(id); return { id, title: 'current' }; },
  readArchiveOverlay: async () => null,
});
const rebuilding = index.rebuild();
index.created({ id: 'one', title: 'initial' });
const first = index.get('one');
assert.equal(first.title, 'initial');
index.created({ id: 'one', title: 'stale' });
assert.equal(index.get('one'), first);
index.observe({ type: 'session.deleted', data: { sessionID: 'gone' } });
index.created({ id: 'gone' });
assert.equal(index.get('gone'), null);
page.resolve({ data: [], next: null });
assert.equal(await rebuilding, true);
assert.deepEqual(reads, ['one']);
assert.equal(index.get('one').title, 'current');
const runtime = createSessionIndexRuntime({
  buildOpenCodeUrl: () => 'http://127.0.0.1:1', getOpenCodeAuthHeaders: () => ({}),
  readArchiveOverlay: async () => null, hiddenSessions: new Set(),
  globalEventHub: { subscribeStatus(callback) { assert.equal(typeof callback, 'function'); } },
});
const calls = [];
const hooks = runtime.sessionHooks((id, at) => calls.push(['notify', id, at]));
assert.equal(hooks.indexCreated, runtime.index.created);
hooks.indexCreated({ id: 'lead', metadata: { openchamber: { lead: { at: 4 } } }, directory: '/test' });
assert.equal(runtime.index.get('lead').leadDirectory, '/test');
runtime.index.touch = id => calls.push(['refresh', id]);
hooks.onSessionArchived('lead', 42);
hooks.onSessionArchived('lead', null);
assert.deepEqual(calls, [['refresh', 'lead'], ['notify', 'lead', 42], ['refresh', 'lead'], ['notify', 'lead', null]]);
console.log('created identity, deletion guard, rebuild reconciliation and archive order passed');
