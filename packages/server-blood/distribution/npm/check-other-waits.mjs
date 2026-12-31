import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const reference = pathToFileURL(resolve(process.argv[2]) + '/').href;
if (process.argv[4]) registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@openchamber/sdk/schemas' && context.parentURL?.startsWith(reference)) {
      return { shortCircuit: true, url: pathToFileURL(resolve(process.argv[4], 'dist/schemas.js')).href };
    }
    return next(specifier, context);
  },
});
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/extension-waits/${name}.js`)));
  const { groupExtensionChecks } = await load('extension-check-groups');
  const { applyCheckResults } = await load('check-results');
  const { scriptHistoryOf } = await load('script-history');
  const { registerExtensionWaitsRoutes } = await load('routes');
  const guest = { waits: [{ id: 'build' }] };
  const rows = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, guestId: 'extension', type: 'build' }));
  const missing = { guestId: null };
  const dropped = { guestId: 'extension', type: 'other' };
  const events = [];
  const result = groupExtensionChecks([...rows, missing, dropped], new Map([['extension', guest]]),
    row => { events.push(row.id); return 'remote'; }, (row, owner) => {
      assert.equal(owner, guest);
      return row.id === 'd';
    });
  assert.equal(result.groups.get('remote').type, guest.waits[0]);
  assert.equal(result.groups.get('remote').waits[0], rows[0]);
  assert.equal(result.unavailable[0], missing);
  assert.equal(result.dropped[0], dropped);
  const handlers = {
    isCurrent(row) { assert.equal(this, handlers); return row.id !== 'd'; },
    endUnreadable(row) { events.push(`invalid:${row.id}`); },
    async removeCompleted(row) {
      assert.equal(row, rows[1]);
      assert.equal(rows[2].wake.outcome, 'fired');
      events.push(`removed:${row.id}`);
    },
  };
  await applyCheckResults(rows, [
    { id: 'a', fired: false, state: { rev: 1 }, label: 'running' },
    { id: 'b', complete: true }, { id: 'b', complete: true }, { id: 'c', fired: true, summary: 'ready' },
    { id: 'c', fired: false, label: 'stale' }, { id: 'd', complete: true }, { id: 'e', complete: false },
  ], handlers);
  assert.deepEqual(events.slice(-2), ['invalid:e', 'removed:b']);
  let remove;
  registerExtensionWaitsRoutes({ get() {}, delete(_, fn) { remove = fn; } }, {
    async stopWaits(id, wait) { events.push([id, wait]); throw Object.assign(new Error('changed'), { status: 409 }); },
  });
  await remove({ params: { sessionID: 's' }, query: { waitId: 'b' } },
    { status(n) { events.push(n); return this; }, json(value) { events.push(value); } });
  return { rows, events, history: scriptHistoryOf({ runCount: -1, lastRunAt: 0 }) };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Extension wait grouping, completion order, stale checks, SDK validation and route errors match');
