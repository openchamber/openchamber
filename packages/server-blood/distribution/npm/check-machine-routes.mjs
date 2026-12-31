import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(root) {
  const load = name => import(pathToFileURL(root(`lib/${name}.js`)).href);
  const { chooseRoute } = await load('nodes/route-choice');
  const { nodeSidebarOf, changesNodeSidebar } = await load('node-self/sidebar');
  const routes = ['direct', 'relay', 'direct', 'relay'].map(kind => ({ kind }));
  const head = Promise.withResolvers();
  const pref = Promise.withResolvers();
  const pending = routes.map(() => Promise.withResolvers());
  const calls = [];
  const options = {
    routes, includeRelay: true, headstart: () => head.promise, preference: () => pref.promise,
    probe: (route, i) => { assert.equal(route, routes[i]); calls.push(i); return pending[i].promise; },
  };
  const task = chooseRoute(options);
  pending[2].resolve('fallback');
  await setImmediate();
  assert.deepEqual(calls, [0, 2]);
  const first = {};
  pending[0].resolve(first);
  const { winner } = await task;
  assert.equal(winner.route, routes[0]);
  assert.equal(winner.result, first);
  const failure = new Error('unavailable');
  const fallback = await chooseRoute({ ...options, probe: async (_, i) => {
    if (i !== 1) throw failure;
    return first;
  } });
  assert.equal(fallback.winner.route, routes[1]);
  assert.equal(fallback.failures[0].error, failure);
  assert.equal(fallback.failures.length, 2);
  const saved = nodeSidebarOf({ sidebarHiddenSections: ['custom'], sessionWorkEnabled: false, sidebarShowPinnedSection: false });
  assert.deepEqual(saved.hiddenSections, ['custom', 'pinned', 'work']);
  return { calls, saved, changed: changesNodeSidebar(['unrelated', 'sessionWorkEnabled']) };
}
assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)),
  await exercise(file => resolve(reference, file)));
console.log('Route preference, relay fallback, failure identity and machine sidebar visibility match');
