import { binding } from '../../native.js';

type Execute<T, R> = (requests: T[]) => Promise<R>;
type Start<T, R> = (key: string, batch: { requests: T[]; execute: Execute<T, R> }) => Promise<R>;
const enqueue = binding<<T, R>(runs: Map<string, unknown>, key: string, request: T,
  execute: Execute<T, R>, start: Start<T, R>) => Promise<R>>('git.enqueue');
const dequeue = binding<<T, R>(runs: Map<string, unknown>, key: string, start: Start<T, R>) => void>('git.dequeue');

export function createSerialRefresh<T, R>({ maxConcurrent = Infinity } = {}) {
  const runs = new Map<string, unknown>();
  const waiting: Array<() => void> = [];
  let running = 0;
  const start: Start<T, R> = (key, { execute, requests }) => {
    const slot = new Promise<void>(resolve => {
      if (running < maxConcurrent) {
        running++;
        resolve();
      } else {
        waiting.push(resolve);
      }
    });
    const pending = (async () => {
      await slot;
      try {
        return await execute(requests);
      } finally {
        const resume = waiting.shift();
        if (resume) resume();
        else running--;
      }
    })();
    void pending.catch(() => undefined).then(() => dequeue(runs, key, start));
    return pending;
  };
  return {
    run(key: string, request: T, execute: Execute<T, R>) {
      return enqueue(runs, key, request, execute, start);
    },
  };
}
