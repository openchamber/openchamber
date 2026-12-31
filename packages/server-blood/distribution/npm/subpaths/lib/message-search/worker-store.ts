import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { openMessageSearchStore } from './store.js';
import type { AsyncMessageSearchStore, MessageSearchStore } from './store.js';
import type { WorkerValueReply } from '../../../contracts/lib/message-search/store-worker.js';
import type * as API from '../../../contracts/lib/message-search/worker-store.js';

type Method = keyof MessageSearchStore;
type Results = { [Name in Method]: ReturnType<MessageSearchStore[Name]> };
type Failure = { id: number; ok: false; name?: string; message: string };
type Notice = { type: 'ready' } | { type: 'init-error'; message: string };
type Pending = { resolve: (reply: WorkerValueReply) => void; reject: (error: Error) => void };

const local = (store: MessageSearchStore): AsyncMessageSearchStore => ({
  readSession: async (...args) => store.readSession(...args),
  upsertSession: async (...args) => store.upsertSession(...args),
  setArchiveState: async (...args) => store.setArchiveState(...args),
  renameSession: async (...args) => store.renameSession(...args),
  moveSession: async (...args) => store.moveSession(...args),
  resetSession: async (...args) => store.resetSession(...args),
  deleteSession: async (...args) => store.deleteSession(...args),
  putMessages: async (...args) => store.putMessages(...args),
  setCursor: async (...args) => store.setCursor(...args),
  markSynced: async (...args) => store.markSynced(...args),
  sessionIds: async () => store.sessionIds(),
  counts: async () => store.counts(),
  markLifecycleComplete: async () => store.markLifecycleComplete(),
  search: async (...args) => store.search(...args),
  searchSessions: async (...args) => store.searchSessions(...args),
  optimizeFts: async () => store.optimizeFts(),
  close: async (...args) => store.close(...args),
});

function rebuildError({ name, message }: Failure) {
  if (name === 'TypeError') return new TypeError(message);
  if (name === 'RangeError') return new RangeError(message);
  const error = new Error(message);
  if (name) error.name = name;
  return error;
}

function ready(worker: Worker) {
  return new Promise<void>((resolve, reject) => {
    const settle = (error?: Error) => {
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
      if (error) reject(error); else resolve();
    };
    const onError = (error: Error) => { settle(error); void worker.terminate(); };
    const onExit = (code: number) => settle(new Error(`message-search worker exited before ready (code ${code})`));
    const onMessage = (notice: Notice | WorkerValueReply | Failure) => {
      if (!('type' in notice)) return;
      if (notice.type === 'ready') settle(); else onError(new Error(notice.message));
    };
    worker.on('message', onMessage);
    worker.once('error', onError);
    worker.once('exit', onExit);
  });
}

const answers = <Name extends Method>(reply: WorkerValueReply, method: Name): reply is WorkerValueReply & { value: Results[Name] } =>
  reply.method === method;

export const openMessageSearchWorkerStore: typeof API.openMessageSearchWorkerStore = async (indexPath, fallbackOpener, options) => {
  const file = new URL('./store-worker.js', import.meta.url);
  if (!existsSync(fileURLToPath(file))) return local(openMessageSearchStore(fallbackOpener(indexPath)));
  const worker = new Worker(file, { workerData: { indexPath }, execArgv: [] });
  const pending = new Map<number, Pending>();
  let lastId = 0;
  let closed = false;
  let expected = false;
  await ready(worker);

  const lost = (error: Error) => {
    closed = true;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
    if (expected) return;
    expected = true;
    options?.onUnexpectedExit?.(error);
  };
  worker.on('message', (reply: Notice | WorkerValueReply | Failure) => {
    if (!('id' in reply)) return;
    const call = pending.get(reply.id);
    pending.delete(reply.id);
    if (reply.ok) call?.resolve(reply); else call?.reject(rebuildError(reply));
  });
  worker.on('error', error => lost(error instanceof Error ? error : new Error(String(error))));
  worker.on('exit', code => lost(new Error(`message-search worker exited (code ${code})`)));

  async function request<Name extends Method>(method: Name, args: Parameters<MessageSearchStore[Name]>): Promise<Results[Name]> {
    if (closed) throw new Error('message-search worker is closed');
    const id = ++lastId;
    const reply = await new Promise<WorkerValueReply>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, method, args });
    });
    if (!answers(reply, method)) throw new Error(`Unexpected message-search worker reply: expected ${method}, got ${reply.method}`);
    return reply.value;
  }
  return {
    readSession: (...args) => request('readSession', args),
    upsertSession: (...args) => request('upsertSession', args),
    setArchiveState: (...args) => request('setArchiveState', args),
    renameSession: (...args) => request('renameSession', args),
    moveSession: (...args) => request('moveSession', args),
    resetSession: (...args) => request('resetSession', args),
    deleteSession: (...args) => request('deleteSession', args),
    putMessages: (...args) => request('putMessages', args),
    setCursor: (...args) => request('setCursor', args),
    markSynced: (...args) => request('markSynced', args),
    sessionIds: () => request('sessionIds', []),
    counts: () => request('counts', []),
    markLifecycleComplete: () => request('markLifecycleComplete', []),
    search: (...args) => request('search', args),
    searchSessions: (...args) => request('searchSessions', args),
    optimizeFts: () => request('optimizeFts', []),
    async close(...args) {
      if (closed) return;
      expected = true;
      try { await request('close', args).catch(() => undefined); } finally {
        closed = true;
        await worker.terminate();
      }
    },
  };
};

export const createIdleClosingStore: typeof API.createIdleClosingStore = async (open, { idleMs }) => {
  let current: Promise<AsyncMessageSearchStore> | null = open();
  let closing = Promise.resolve();
  let active = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function rest() {
    clearTimeout(timer);
    if (closed || active || !current) return;
    timer = setTimeout(() => {
      const store = current;
      if (active || !store) return;
      current = null;
      closing = store.then(opened => opened.close({ reclaimSpace: true })).catch(() => undefined);
    }, idleMs);
    timer.unref?.();
  }
  function reopen() {
    const opening = closing.then(open);
    current = opening;
    opening.catch(() => { if (current === opening) current = null; });
    return opening;
  }
  async function withStore<Result>(work: (store: AsyncMessageSearchStore) => Promise<Result>) {
    if (closed) throw new Error('message-search store is closed');
    clearTimeout(timer);
    active++;
    try { return await work(await (current ?? reopen())); } finally {
      active--;
      rest();
    }
  }
  await current;
  rest();
  return {
    readSession: (...args) => withStore(store => store.readSession(...args)),
    upsertSession: (...args) => withStore(store => store.upsertSession(...args)),
    setArchiveState: (...args) => withStore(store => store.setArchiveState(...args)),
    renameSession: (...args) => withStore(store => store.renameSession(...args)),
    moveSession: (...args) => withStore(store => store.moveSession(...args)),
    resetSession: (...args) => withStore(store => store.resetSession(...args)),
    deleteSession: (...args) => withStore(store => store.deleteSession(...args)),
    putMessages: (...args) => withStore(store => store.putMessages(...args)),
    setCursor: (...args) => withStore(store => store.setCursor(...args)),
    markSynced: (...args) => withStore(store => store.markSynced(...args)),
    sessionIds: () => withStore(store => store.sessionIds()),
    counts: () => withStore(store => store.counts()),
    markLifecycleComplete: () => withStore(store => store.markLifecycleComplete()),
    search: (...args) => withStore(store => store.search(...args)),
    searchSessions: (...args) => withStore(store => store.searchSessions(...args)),
    optimizeFts: () => withStore(store => store.optimizeFts()),
    async close(...args) {
      closed = true;
      clearTimeout(timer);
      const store = current;
      current = null;
      await closing;
      if (store) await store.then(opened => opened.close(...args), () => undefined);
    },
  };
};
