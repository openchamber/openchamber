import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { SqliteOpener } from './sqlite.js';
import { openMessageSearchStore } from './store.js';
import type { AsyncMessageSearchStore, MessageSearchStore } from './store.js';
import type { WorkerCall, WorkerValueReply } from './store-worker.js';

type WorkerReply =
  | { type: 'ready' }
  | { type: 'init-error'; message: string }
  | WorkerValueReply
  | { id: number; ok: false; name?: string; message: string };

const resolveWorkerUrl = (): URL | null => {
  const isTsSource = import.meta.url.endsWith('.ts');
  if (!isTsSource) {
    const jsUrl = new URL('./store-worker.js', import.meta.url);
    return fs.existsSync(fileURLToPath(jsUrl)) ? jsUrl : null;
  }
  if (process.versions.bun) {
    const tsUrl = new URL('./store-worker.ts', import.meta.url);
    return fs.existsSync(fileURLToPath(tsUrl)) ? tsUrl : null;
  }
  return null;
};

const wrapSyncStore = (store: MessageSearchStore): AsyncMessageSearchStore => ({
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

const reconstructError = (name: string | undefined, message: string): Error => {
  if (name === 'TypeError') return new TypeError(message);
  if (name === 'RangeError') return new RangeError(message);
  const error = new Error(message);
  if (name) error.name = name;
  return error;
};

export const openMessageSearchWorkerStore = async (
  indexPath: string,
  fallbackOpener: SqliteOpener,
  options?: { onUnexpectedExit?: (error: Error) => void },
): Promise<AsyncMessageSearchStore> => {
  const workerUrl = resolveWorkerUrl();
  if (!workerUrl) {
    return wrapSyncStore(openMessageSearchStore(fallbackOpener(indexPath)));
  }

  const worker = new Worker(workerUrl, { workerData: { indexPath }, execArgv: [] });
  let nextId = 1;
  let closed = false;
  let closing = false;
  let notifiedExit = false;
  const pending = new Map<number, { resolve: (reply: WorkerValueReply) => void; reject: (error: Error) => void }>();

  const rejectAll = (error: Error) => {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  const notifyUnexpectedExit = (error: Error) => {
    if (closing || notifiedExit) return;
    notifiedExit = true;
    options?.onUnexpectedExit?.(error);
  };

  await new Promise<void>((resolve, reject) => {
    const onMessage = (message: WorkerReply) => {
      if ('type' in message) {
        cleanup();
        if (message.type === 'ready') resolve();
        else {
          void worker.terminate();
          reject(new Error(message.message));
        }
      }
    };
    const onError = (error: Error) => {
      cleanup();
      void worker.terminate();
      reject(error);
    };
    const onExit = (code: number) => {
      cleanup();
      reject(new Error(`message-search worker exited before ready (code ${code})`));
    };
    const cleanup = () => {
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    };
    worker.on('message', onMessage);
    worker.once('error', onError);
    worker.once('exit', onExit);
  });

  worker.on('message', (message: WorkerReply) => {
    if (!('id' in message)) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.ok) entry.resolve(message);
    else entry.reject(reconstructError(message.name, message.message));
  });

  worker.on('error', (error) => {
    closed = true;
    const normalized = error instanceof Error ? error : new Error(String(error));
    rejectAll(normalized);
    notifyUnexpectedExit(normalized);
  });

  worker.on('exit', (code) => {
    closed = true;
    const exitError = new Error(`message-search worker exited (code ${code})`);
    rejectAll(exitError);
    notifyUnexpectedExit(exitError);
  });

  const send = (build: (id: number) => WorkerCall): Promise<WorkerValueReply> => {
    if (closed) return Promise.reject(new Error('message-search worker is closed'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(build(id));
    });
  };

  const unexpectedReply = (expected: string, actual: string): never => {
    throw new Error(`Unexpected message-search worker reply: expected ${expected}, got ${actual}`);
  };

  return {
    readSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'readSession', args }));
      return reply.method === 'readSession' ? reply.value : unexpectedReply('readSession', reply.method);
    },
    upsertSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'upsertSession', args }));
      return reply.method === 'upsertSession' ? reply.value : unexpectedReply('upsertSession', reply.method);
    },
    setArchiveState: async (...args) => {
      const reply = await send((id) => ({ id, method: 'setArchiveState', args }));
      return reply.method === 'setArchiveState' ? reply.value : unexpectedReply('setArchiveState', reply.method);
    },
    renameSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'renameSession', args }));
      return reply.method === 'renameSession' ? reply.value : unexpectedReply('renameSession', reply.method);
    },
    moveSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'moveSession', args }));
      return reply.method === 'moveSession' ? reply.value : unexpectedReply('moveSession', reply.method);
    },
    resetSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'resetSession', args }));
      return reply.method === 'resetSession' ? reply.value : unexpectedReply('resetSession', reply.method);
    },
    deleteSession: async (...args) => {
      const reply = await send((id) => ({ id, method: 'deleteSession', args }));
      return reply.method === 'deleteSession' ? reply.value : unexpectedReply('deleteSession', reply.method);
    },
    putMessages: async (...args) => {
      const reply = await send((id) => ({ id, method: 'putMessages', args }));
      return reply.method === 'putMessages' ? reply.value : unexpectedReply('putMessages', reply.method);
    },
    setCursor: async (...args) => {
      const reply = await send((id) => ({ id, method: 'setCursor', args }));
      return reply.method === 'setCursor' ? reply.value : unexpectedReply('setCursor', reply.method);
    },
    markSynced: async (...args) => {
      const reply = await send((id) => ({ id, method: 'markSynced', args }));
      return reply.method === 'markSynced' ? reply.value : unexpectedReply('markSynced', reply.method);
    },
    sessionIds: async () => {
      const reply = await send((id) => ({ id, method: 'sessionIds', args: [] }));
      return reply.method === 'sessionIds' ? reply.value : unexpectedReply('sessionIds', reply.method);
    },
    counts: async () => {
      const reply = await send((id) => ({ id, method: 'counts', args: [] }));
      return reply.method === 'counts' ? reply.value : unexpectedReply('counts', reply.method);
    },
    markLifecycleComplete: async () => {
      const reply = await send((id) => ({ id, method: 'markLifecycleComplete', args: [] }));
      return reply.method === 'markLifecycleComplete' ? reply.value : unexpectedReply('markLifecycleComplete', reply.method);
    },
    search: async (...args) => {
      const reply = await send((id) => ({ id, method: 'search', args }));
      return reply.method === 'search' ? reply.value : unexpectedReply('search', reply.method);
    },
    searchSessions: async (...args) => {
      const reply = await send((id) => ({ id, method: 'searchSessions', args }));
      return reply.method === 'searchSessions' ? reply.value : unexpectedReply('searchSessions', reply.method);
    },
    optimizeFts: async () => {
      const reply = await send((id) => ({ id, method: 'optimizeFts', args: [] }));
      return reply.method === 'optimizeFts' ? reply.value : unexpectedReply('optimizeFts', reply.method);
    },
    close: async (...args) => {
      if (closed) return;
      closing = true;
      try {
        await send((id) => ({ id, method: 'close', args })).catch(() => undefined);
      } finally {
        closed = true;
        await worker.terminate();
      }
    },
  };
};

export const createIdleClosingStore = async (
  open: () => Promise<AsyncMessageSearchStore>,
  { idleMs, setTimer = setTimeout, clearTimer = clearTimeout }: {
    idleMs: number;
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  },
): Promise<AsyncMessageSearchStore> => {
  let current: Promise<AsyncMessageSearchStore> | null = open();
  let closing: Promise<void> = Promise.resolve();
  let active = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const cancelIdle = () => {
    if (timer) clearTimer(timer);
    timer = null;
  };

  const closeWhenIdle = () => {
    cancelIdle();
    if (closed || active > 0 || !current) return;
    timer = setTimer(() => {
      timer = null;
      if (active > 0 || !current) return;
      const store = current;
      current = null;
      closing = store.then((opened) => opened.close({ reclaimSpace: true })).catch(() => undefined);
    }, idleMs);
    timer.unref?.();
  };

  const withStore = async <Result>(call: (store: AsyncMessageSearchStore) => Promise<Result>): Promise<Result> => {
    if (closed) throw new Error('message-search store is closed');
    cancelIdle();
    active += 1;
    try {
      if (!current) {
        const opening = closing.then(open);
        current = opening;
        opening.catch(() => {
          if (current === opening) current = null;
        });
      }
      return await call(await current);
    } finally {
      active -= 1;
      closeWhenIdle();
    }
  };

  await current;
  closeWhenIdle();
  return {
    readSession: (...args) => withStore((store) => store.readSession(...args)),
    upsertSession: (...args) => withStore((store) => store.upsertSession(...args)),
    setArchiveState: (...args) => withStore((store) => store.setArchiveState(...args)),
    renameSession: (...args) => withStore((store) => store.renameSession(...args)),
    moveSession: (...args) => withStore((store) => store.moveSession(...args)),
    resetSession: (...args) => withStore((store) => store.resetSession(...args)),
    deleteSession: (...args) => withStore((store) => store.deleteSession(...args)),
    putMessages: (...args) => withStore((store) => store.putMessages(...args)),
    setCursor: (...args) => withStore((store) => store.setCursor(...args)),
    markSynced: (...args) => withStore((store) => store.markSynced(...args)),
    sessionIds: () => withStore((store) => store.sessionIds()),
    counts: () => withStore((store) => store.counts()),
    markLifecycleComplete: () => withStore((store) => store.markLifecycleComplete()),
    search: (...args) => withStore((store) => store.search(...args)),
    searchSessions: (...args) => withStore((store) => store.searchSessions(...args)),
    optimizeFts: () => withStore((store) => store.optimizeFts()),
    close: async (...args) => {
      closed = true;
      cancelIdle();
      const store = current;
      current = null;
      await closing;
      if (store) await store.then((opened) => opened.close(...args), () => undefined);
    },
  };
};
