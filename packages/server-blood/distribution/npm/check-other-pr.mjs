import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/pr-watch/${name}.js`)));
  const queue = await load('queue-removal');
  const wake = await load('wake-message');
  const { createReadClock } = await load('unreadable');
  const event = { id: 'one', createdAt: new Date(5000).toISOString(), reason: ' <removed>\u200b\n now ' };
  assert.equal(queue.latestQueueRemovalSchema.parse({ ...event, createdAt: 'bad' }), undefined);
  const unseen = queue.armQueueRemoval(undefined, undefined, 5500);
  const empty = queue.armQueueRemoval(undefined, null, 5500);
  const known = queue.armQueueRemoval(unseen, event, 5500);
  const states = [undefined, unseen, empty, known].flatMap(previous =>
    [undefined, null, event, { ...event, id: 'two' }].flatMap(observed =>
      [4999, 5000, 5999, 6000].map(at => queue.observeQueueRemoval(previous, observed, at))));
  assert.equal(queue.observeQueueRemoval(unseen, event, 5500).degraded, true);
  assert.equal(queue.observeQueueRemoval(empty, event, 5500).reason, 'removed now');
  assert.equal(queue.armQueueRemoval(known, event, 5500).cursor, known.cursor);
  let time = 0;
  const clock = createReadClock(() => time);
  const watch = { startedAt: time };
  time = 1800000;
  assert.equal(clock.isUnreadable(watch), true);
  clock.markRead(watch);
  assert.equal(clock.isUnreadable(watch), false);
  assert.equal(clock.isUnreadable({ ...watch }), true);
  const results = [wake.EVENTS, ['unreadable'], ['activity', 'checks-failed']].map(events => {
    const message = wake.buildWakeMessage({ url: 'https://test.invalid/"&<>', wake: {
      events, authors: ['one', '<one>', 'two'], failedChecks: Array.from({ length: 10 }, (_, n) => `check ${n}`),
      queueRemovalReason: 'removed now',
    } }, 34);
    assert.equal(message.metadata.events, events);
    assert.deepEqual(message.metadata.authors, ['one', 'two']);
    return message;
  });
  return { states, results };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('PR cursor precision, missing timelines, event identity, unreadable deadlines and wake messages match');
