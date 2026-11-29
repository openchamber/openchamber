import { PerformanceObserver, performance } from 'node:perf_hooks';
import v8 from 'node:v8';
import vm from 'node:vm';

export const IDLE_HEAP_TRIM_QUIET_MS = 3000;
export const IDLE_HEAP_TRIM_MIN_SLACK_BYTES = 16 * 1024 * 1024;
export const IDLE_HEAP_TRIM_MIN_INTERVAL_MS = 30_000;

let exposedGc = null;

const collectAllAvailableGarbage = () => {
  if (!exposedGc) {
    v8.setFlagsFromString('--expose-gc');
    exposedGc = vm.runInNewContext('gc');
    v8.setFlagsFromString('--no-expose-gc');
  }
  exposedGc({ type: 'major', execution: 'sync', flavor: 'last-resort' });
};

const observeGarbageCollections = (onCollection) => {
  const deliver = (entries) => {
    for (const entry of entries) onCollection(entry.startTime);
  };
  const observer = new PerformanceObserver((list) => deliver(list.getEntries()));
  observer.observe({ entryTypes: ['gc'] });
  return {
    takePending: () => deliver(observer.takeRecords()),
    stop: () => observer.disconnect(),
  };
};

const heapSlack = ({ total_heap_size: total, used_heap_size: used }) => total - used;

export const startIdleHeapTrim = ({
  collect = collectAllAvailableGarbage,
  observe = observeGarbageCollections,
  heapStatistics = () => v8.getHeapStatistics(),
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  afterPendingCallbacks = setImmediate,
} = {}) => {
  let timer = null;
  let lastCollectionAt = -Infinity;
  let trimStartedAt = -Infinity;
  let trimEndedAt = -Infinity;
  let slackLeftByTrim = 0;
  let collections = null;

  const trimIfWorthIt = () => {
    collections.takePending();
    if (now() - lastCollectionAt < IDLE_HEAP_TRIM_QUIET_MS) return;
    const slack = heapSlack(heapStatistics());
    slackLeftByTrim = Math.min(slackLeftByTrim, slack);
    if (now() - trimStartedAt < IDLE_HEAP_TRIM_MIN_INTERVAL_MS) return;
    if (slack - slackLeftByTrim < IDLE_HEAP_TRIM_MIN_SLACK_BYTES) return;
    trimStartedAt = now();
    collect();
    trimEndedAt = now();
    slackLeftByTrim = heapSlack(heapStatistics());
  };

  collections = observe((collectionStartedAt) => {
    if (collectionStartedAt >= trimStartedAt && collectionStartedAt <= trimEndedAt) return;
    lastCollectionAt = Math.max(lastCollectionAt, collectionStartedAt);
    if (timer) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      afterPendingCallbacks(trimIfWorthIt);
    }, IDLE_HEAP_TRIM_QUIET_MS);
    timer?.unref?.();
  });

  return () => {
    collections.stop();
    if (timer) clearTimer(timer);
    timer = null;
  };
};
