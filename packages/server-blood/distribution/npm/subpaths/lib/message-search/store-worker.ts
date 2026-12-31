import { parentPort, workerData } from 'node:worker_threads';
import { isRecord, isString } from '../shared/object-guards.js';
import { loadSqliteOpener } from './sqlite.js';
import { openMessageSearchStore } from './store.js';
import type { MessageSearchStore } from './store.js';
import type { WorkerCall } from '../../../contracts/lib/message-search/store-worker.js';
export type { WorkerCall, WorkerValueReply } from '../../../contracts/lib/message-search/store-worker.js';

type Arguments = { [Method in keyof MessageSearchStore]: Parameters<MessageSearchStore[Method]> };
type Results = { [Method in keyof MessageSearchStore]: ReturnType<MessageSearchStore[Method]> };
type Handlers = { [Method in keyof MessageSearchStore]: (...args: Arguments[Method]) => Results[Method] };
type Call<Method extends keyof MessageSearchStore> = { [Name in Method]: { id: number; method: Name; args: Arguments[Name] } }[Method];

const port = parentPort;
if (!port) throw new Error('message-search store-worker must run inside a worker thread');

function start() {
  const path = isRecord(workerData) && isString(workerData.indexPath) ? workerData.indexPath : '';
  if (!path) throw new Error('Missing indexPath');
  const opener = loadSqliteOpener();
  if (!opener) throw new Error('SQLite is unavailable in worker thread');
  return openMessageSearchStore(opener(path));
}
const answer = <Method extends keyof MessageSearchStore>(handlers: Handlers, { method, args }: Call<Method>) => handlers[method](...args);

let store: MessageSearchStore | undefined;
try {
  store = start();
  port.postMessage({ type: 'ready' });
} catch (error) {
  port.postMessage({ type: 'init-error', message: error instanceof Error ? error.message : String(error) });
}
if (store) {
  const handlers: Handlers = store;
  port.on('message', (call: WorkerCall) => {
    const { id, method } = call;
    try {
      port.postMessage({ id, ok: true, method, value: answer(handlers, call) });
      if (method === 'close') port.close();
    } catch (error) {
      port.postMessage({
        id, ok: false,
        name: error instanceof Error ? error.name : 'Error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
