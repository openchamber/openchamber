import assert from 'node:assert/strict';
import test from 'node:test';

import {
  IDLE_HEAP_TRIM_MIN_INTERVAL_MS,
  IDLE_HEAP_TRIM_MIN_SLACK_BYTES,
  IDLE_HEAP_TRIM_QUIET_MS,
  startIdleHeapTrim,
} from './idle-heap-trim.mjs';

const MB = 1024 * 1024;

const createHarness = ({ slack = IDLE_HEAP_TRIM_MIN_SLACK_BYTES + MB, slackAfterTrim = MB } = {}) => {
  const harness = { clock: 0, timers: [], deferred: [], unreported: [], collections: 0, slack, onCollection: null };
  harness.stop = startIdleHeapTrim({
    collect: () => {
      harness.collections += 1;
      harness.clock += 30;
      harness.slack = slackAfterTrim;
    },
    observe: (onCollection) => {
      harness.onCollection = onCollection;
      return {
        takePending: () => {
          for (const at of harness.unreported.splice(0)) onCollection(at);
        },
        stop: () => { harness.onCollection = null; },
      };
    },
    heapStatistics: () => ({ total_heap_size: 100 * MB + harness.slack, used_heap_size: 100 * MB }),
    now: () => harness.clock,
    setTimer: (callback, delay) => {
      const timer = { callback, at: harness.clock + delay, cleared: false };
      harness.timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => { timer.cleared = true; },
    afterPendingCallbacks: (callback) => { harness.deferred.push(callback); },
  });
  harness.gc = (at = harness.clock) => harness.onCollection?.(at);
  harness.advance = (ms) => {
    harness.clock += ms;
    for (const timer of harness.timers.splice(0)) {
      if (timer.cleared) continue;
      if (timer.at <= harness.clock) timer.callback();
      else harness.timers.push(timer);
    }
    for (const callback of harness.deferred.splice(0)) callback();
  };
  return harness;
};

test('collects once the heap has been quiet after a burst of collections', () => {
  const harness = createHarness();
  harness.gc();
  harness.advance(1000);
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS - 1);
  assert.equal(harness.collections, 0);
  harness.advance(1);
  assert.equal(harness.collections, 1);
});

test('leaves a heap with little to give back alone', () => {
  const harness = createHarness({ slack: IDLE_HEAP_TRIM_MIN_SLACK_BYTES - 1 });
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 0);
});

test('skips the trim when a collection that ran just before is not reported yet', () => {
  const harness = createHarness();
  harness.gc();
  harness.clock += IDLE_HEAP_TRIM_QUIET_MS;
  harness.timers.shift().callback();
  assert.equal(harness.deferred.length, 1);
  harness.unreported.push(harness.clock);
  harness.deferred.shift()();
  assert.equal(harness.collections, 0);
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
});

test('measures slack against what is left when the interval ends, not the last trim', () => {
  const harness = createHarness({ slackAfterTrim: 25 * MB });
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
  harness.slack = 4 * MB;
  harness.advance(1); // Start the external GC after the trim's end timestamp.
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  harness.slack = 36 * MB;
  harness.advance(IDLE_HEAP_TRIM_MIN_INTERVAL_MS);
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 2);
});

test('waits the minimum interval before collecting again', () => {
  const harness = createHarness();
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
  harness.slack = IDLE_HEAP_TRIM_MIN_SLACK_BYTES * 2;
  harness.advance(1); // The external GC must not share the trim's end timestamp.
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
  harness.advance(IDLE_HEAP_TRIM_MIN_INTERVAL_MS);
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 2);
});

test('does not trim again for slack the last trim could not return', () => {
  const stubborn = IDLE_HEAP_TRIM_MIN_SLACK_BYTES + 2 * MB;
  const harness = createHarness({ slack: stubborn + MB, slackAfterTrim: stubborn });
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
  harness.advance(IDLE_HEAP_TRIM_MIN_INTERVAL_MS);
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
});

test('does not count its own collection as new activity', () => {
  const harness = createHarness();
  harness.gc();
  harness.advance(IDLE_HEAP_TRIM_QUIET_MS);
  assert.equal(harness.collections, 1);
  harness.gc(harness.clock - 15);
  assert.equal(harness.timers.filter((timer) => !timer.cleared).length, 0);
});

test('stops observing when stopped', () => {
  const harness = createHarness();
  harness.stop();
  assert.equal(harness.onCollection, null);
});
