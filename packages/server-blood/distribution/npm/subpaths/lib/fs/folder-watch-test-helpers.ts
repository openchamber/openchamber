import { EventEmitter } from 'node:events';
import type * as contract from '../../../contracts/lib/fs/folder-watch-test-helpers.js';

type Harness = ReturnType<typeof contract.folderWatchHarness>;
type Job = ReturnType<Harness['timers']['setTimeout']>;
export const folderWatchHarness: typeof contract.folderWatchHarness = () => {
  const watchers: Harness['watchers'] = [];
  const jobs = new Set<Job>();
  let time = 0;
  let failed = false;
  function timer(callback: Job['callback'], ms: number, repeat = 0) {
    const job = { callback, due: time + ms, repeat, unref() {} };
    jobs.add(job);
    return job;
  }
  const clear = (job?: Job | null) => !!job && jobs.delete(job);
  return {
    watchers, jobs,
    fail(value) { failed = value; },
    fsWatch(root, options, callback) {
      if (failed) throw new Error('watch unavailable');
      const watcher = Object.assign(new EventEmitter(), {
        root, options, closed: false,
        close() { watcher.closed = true; watcher.emit('close'); },
        signal() { if (!watcher.closed) callback('change'); },
      });
      watchers.push(watcher);
      return watcher;
    },
    timers: {
      setTimeout: (callback, ms) => timer(callback, ms),
      setInterval: (callback, ms) => timer(callback, ms, ms),
      clearTimeout: clear, clearInterval: clear,
    },
    async advance(ms) {
      const end = time + ms;
      while (jobs.size) {
        const [first] = [...jobs].sort((a, b) => a.due - b.due);
        if (!first || first.due > end) break;
        time = first.due;
        if (first.repeat) first.due += first.repeat;
        else jobs.delete(first);
        await first.callback();
      }
      time = end;
    },
  };
};
