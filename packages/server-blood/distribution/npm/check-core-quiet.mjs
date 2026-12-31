import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/event-stream/quiet-compaction.js');
const { createQuietCompaction } = await import(pathToFileURL(file));
let now = 100;
const views = [];
const settled = [];
const quiet = createQuietCompaction({
  client: () => ({ session: {
    get: async () => ({ time: { idle: 42, viewed: 42 } }),
    view: async input => views.push(input),
  } }),
  now: () => now,
  onSettled: id => settled.push(id),
});
const send = (type, data = {}) => quiet.admit({ type: `session.${type}`, created: 41, data: { sessionID: 's', ...data } });
await quiet.mark('s');
assert.deepEqual(quiet.filterActive({ data: { s: {}, other: 1 }, time: 7 }), { data: { other: 1 }, time: 7 });
assert.deepEqual(send('execution.started'), []);
send('inbox.enqueued', { item: { type: 'compaction' }, inboxID: 'i' });
assert.equal(send('inbox.delivered', { inboxID: 'i' }).length, 1);
send('compaction.ended');
assert.deepEqual(send('execution.succeeded'), []);
assert.deepEqual(views, [{ sessionID: 's', idle: 43 }]);
assert.deepEqual(settled, ['s']);
await quiet.mark('s');
send('execution.started');
assert.deepEqual(send('step.started').map(row => row.type), ['session.status', 'session.step.started']);
assert.equal(quiet.isQuiet('s'), false);
send('execution.succeeded');
const slow = quiet.mark('s');
send('execution.started');
send('execution.succeeded');
await slow;
assert.equal(quiet.isQuiet('s'), false);
await quiet.mark('s');
now += 30000;
assert(quiet.isQuiet('s'));
now++;
assert(!quiet.isQuiet('s'));
console.log('Compaction visibility, concurrent turns, preserved read timestamp and expiry passed.');
