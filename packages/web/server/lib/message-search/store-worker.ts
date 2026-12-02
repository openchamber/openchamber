import { parentPort, workerData } from 'node:worker_threads';
import { isRecord, isString } from '../shared/object-guards.js';
import { loadSqliteOpener } from './sqlite.js';
import { openMessageSearchStore } from './store.js';
import type { MessageSearchStore } from './store.js';

export type WorkerCall = {
  [M in keyof MessageSearchStore]: { id: number; method: M; args: Parameters<MessageSearchStore[M]> };
}[keyof MessageSearchStore];

export type WorkerValueReply = {
  [M in keyof MessageSearchStore]: { id: number; ok: true; method: M; value: ReturnType<MessageSearchStore[M]> };
}[keyof MessageSearchStore];

const port = parentPort;
if (!port) {
  throw new Error('message-search store-worker must run inside a worker thread');
}

const indexPath = isRecord(workerData) && isString(workerData.indexPath) && workerData.indexPath.length > 0 ? workerData.indexPath : null;
const opener = loadSqliteOpener();
if (!opener || !indexPath) {
  port.postMessage({ type: 'init-error', message: !indexPath ? 'Missing indexPath' : 'SQLite is unavailable in worker thread' });
} else {
  let store: MessageSearchStore | null = null;
  try {
    store = openMessageSearchStore(opener(indexPath));
    port.postMessage({ type: 'ready' });
  } catch (error) {
    port.postMessage({
      type: 'init-error',
      message: error instanceof Error ? error.message : String(error),
    });
  }

  if (store) {
    const activeStore = store;
    const handleCall = (call: WorkerCall): WorkerValueReply => {
      switch (call.method) {
        case 'readSession': return { id: call.id, ok: true, method: call.method, value: activeStore.readSession(...call.args) };
        case 'upsertSession': return { id: call.id, ok: true, method: call.method, value: activeStore.upsertSession(...call.args) };
        case 'setArchiveState': return { id: call.id, ok: true, method: call.method, value: activeStore.setArchiveState(...call.args) };
        case 'renameSession': return { id: call.id, ok: true, method: call.method, value: activeStore.renameSession(...call.args) };
        case 'moveSession': return { id: call.id, ok: true, method: call.method, value: activeStore.moveSession(...call.args) };
        case 'resetSession': return { id: call.id, ok: true, method: call.method, value: activeStore.resetSession(...call.args) };
        case 'deleteSession': return { id: call.id, ok: true, method: call.method, value: activeStore.deleteSession(...call.args) };
        case 'putMessages': return { id: call.id, ok: true, method: call.method, value: activeStore.putMessages(...call.args) };
        case 'setCursor': return { id: call.id, ok: true, method: call.method, value: activeStore.setCursor(...call.args) };
        case 'markSynced': return { id: call.id, ok: true, method: call.method, value: activeStore.markSynced(...call.args) };
        case 'sessionIds': return { id: call.id, ok: true, method: call.method, value: activeStore.sessionIds() };
        case 'counts': return { id: call.id, ok: true, method: call.method, value: activeStore.counts() };
        case 'markLifecycleComplete': return { id: call.id, ok: true, method: call.method, value: activeStore.markLifecycleComplete() };
        case 'search': return { id: call.id, ok: true, method: call.method, value: activeStore.search(...call.args) };
        case 'searchSessions': return { id: call.id, ok: true, method: call.method, value: activeStore.searchSessions(...call.args) };
        case 'optimizeFts': return { id: call.id, ok: true, method: call.method, value: activeStore.optimizeFts() };
        case 'close': return { id: call.id, ok: true, method: call.method, value: activeStore.close(...call.args) };
      }
    };

    port.on('message', (message: WorkerCall) => {
      try {
        port.postMessage(handleCall(message));
        if (message.method === 'close') {
          port.close();
        }
      } catch (error) {
        port.postMessage({
          id: message.id,
          ok: false,
          name: error instanceof Error ? error.name : 'Error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
  }
}
