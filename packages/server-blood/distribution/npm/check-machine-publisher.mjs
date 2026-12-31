import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/node-self/status-publisher.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(path) {
  const { createNodeStatusPublisher } = await import(pathToFileURL(path).href);
  const events = [];
  let time = 0;
  const reads = [];
  const timers = [];
  const { notify, close } = createNodeStatusPublisher({
    now: () => time, publish: event => events.push(event),
    logger: { warn: message => events.push(message) },
    readStatus: () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
    setTimer(callback, ms) {
      const timer = { callback, unref() { assert.equal(this, timer); events.push(ms); } };
      timers.push(timer);
      return timer;
    },
    clearTimer(timer) { assert.equal(timer, timers.at(-1)); events.push('cleared'); },
  });
  notify();
  notify();
  assert.equal(reads.length, 1);
  const initial = { slots: 1, icon: 'laptop' };
  reads[0].resolve(initial);
  await setImmediate();
  assert.equal(events[0].properties, initial);
  notify();
  assert.equal(timers.length, 1);
  time = 2000;
  timers[0].callback();
  reads[1].resolve({ ...initial, irrelevant: true });
  await setImmediate();
  notify();
  reads[2].reject(new Error('offline'));
  await setImmediate();
  notify();
  reads[3].resolve({ ...initial, slots: 2 });
  await setImmediate();
  time++;
  notify();
  close();
  notify();
  assert.equal(reads.length, 4);
  assert.equal(events.at(-1), 'cleared');
  return events;
}
assert.deepEqual(await exercise(installed), await exercise(resolve(reference, file)));
console.log('Concurrent status reads coalesce, irrelevant changes are ignored and close retires the timer');
