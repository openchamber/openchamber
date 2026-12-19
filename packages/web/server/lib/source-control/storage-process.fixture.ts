import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createBindingStore } from './binding-storage.js';
import { createMutationStore } from './mutation-storage.js';
import { createSourceControlAuditStore } from './audit-storage.js';
import { createMutationExecutor } from './mutation-executor.js';
import { withSourceControlFileLock } from './file-lock.js';
import { createReadHold, HELD_READ_LOCK_WAIT_MS } from './storage-read-hold.test-support.js';
import type { Serializable } from 'node:child_process';
import type { MutationClaim, MutationCompletion } from './mutation-storage.js';
import type { StorageFixtureRequest } from './storage-read-hold.test-support.js';

const [kind, filePath, scenario] = process.argv.slice(2);
const requiredFilePath = () => {
  if (filePath === undefined) throw new TypeError('Missing storage fixture file path');
  return filePath;
};
const lockPath = `${filePath}.lock`;
const readHold = createReadHold(filePath, lockPath);
let lockClockOffset = 0;
if (scenario === 'advance-lock-clock') {
  const now = performance.now.bind(performance);
  Object.defineProperty(performance, 'now', { value: () => now() + lockClockOffset });
}
const options = {
  lockWaitMs: kind === 'executor' ? 300 : HELD_READ_LOCK_WAIT_MS,
  fsImpl: {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      if (scenario === 'fail-lock-open' && args[0] === lockPath && args[1] === 'wx') {
        throw Object.assign(new Error('Fixture lock open denied'), { code: 'EACCES' });
      }
      return fs.open(...args).catch((error: NodeJS.ErrnoException) => {
        if (scenario === 'advance-lock-clock' && args[0] === lockPath && error.code === 'EEXIST') {
          lockClockOffset = 1_000;
        }
        readHold.noteBusyLock(args[0], error);
        throw error;
      });
    },
    readFile: new Proxy(fs.readFile, {
      async apply(readFile, _receiver, args: Parameters<typeof fs.readFile>) {
        readHold.beforeRead(args[0]);
        return readFile(...args);
      },
    }),
  },
};
const makeBindingStore = () => createBindingStore({ ...options, filePath: requiredFilePath() });
const makeMutationStore = () => createMutationStore({ ...options, filePath: requiredFilePath() });
const makeAuditStore = () => {
  const auditOptions: Parameters<typeof createSourceControlAuditStore>[0] = { ...options };
  if (filePath !== undefined) auditOptions.filePath = filePath;
  return createSourceControlAuditStore(auditOptions);
};
type Executor = ReturnType<typeof createMutationExecutor>;
type FixtureStore = ReturnType<typeof makeBindingStore | typeof makeMutationStore | typeof makeAuditStore> | Executor;
interface FixtureFactories { [kind: string]: () => FixtureStore }
const stores: FixtureFactories = {
  binding: makeBindingStore,
  mutation: makeMutationStore,
  audit: makeAuditStore,
  executor: () => createMutationExecutor({
    store: makeMutationStore(),
    auditStore: createSourceControlAuditStore({ ...options, filePath: `${filePath}.audit.json` }),
    runtimeIdentity: { id: `server_${process.pid}`, platform: 'web' },
  }),
};
type FixtureCall = StorageFixtureRequest & { id: string };
type FixtureMessage = FixtureCall | { release: string };
type FixtureArgs = NonNullable<StorageFixtureRequest['args']>;
const isExecute = (message: FixtureCall): message is FixtureCall & { args: [MutationClaim] } => message.method === 'execute';
interface FixtureError { code?: unknown; status?: unknown; message?: unknown; current?: unknown }
const hasErrorFields = (error: unknown): error is FixtureError => error != null;
const isFixtureMethod = (value: unknown): value is (...args: FixtureArgs) => Serializable | null | Promise<Serializable | null> =>
  typeof value === 'function';
type MethodsOf<Store> = Store extends FixtureStore ? Store[keyof Store] : never;
interface FixtureMethods { [method: string]: MethodsOf<FixtureStore> }
const callStore = (store: FixtureMethods, method: string, args: FixtureArgs) => {
  const operation: unknown = store[method];
  if (!isFixtureMethod(operation)) throw new TypeError('Storage fixture method is not callable');
  return operation.apply(store, args);
};
const store = stores[kind ?? 'undefined']?.();
const releases = new Map<string, () => void>();
const send = process.send?.bind(process);
if (!send) throw new TypeError('Storage fixture requires an IPC channel');
process.on('message', async (message: FixtureMessage) => {
  if ('release' in message) {
    releases.get(message.release)?.();
    return;
  }
  const { id, method, args = [], hold = false, outcome = 'succeeded' } = message;
  try {
    let value: Serializable | null | void = undefined;
    if (method === 'hold-next-read') {
      readHold.arm();
    } else if (method === 'hold-lock') {
      value = await withSourceControlFileLock(requiredFilePath(), async () => {
        const waiting = new Promise<void>((resolve) => releases.set(id, resolve));
        send({ event: 'locked', id });
        await waiting;
      });
    } else if (isExecute(message)) {
      if (!store || !('execute' in store)) throw new TypeError('Storage fixture has no mutation executor');
      value = await store.execute({
        record: message.args[0],
        providerAccountId: 'github.com#42',
        perform: async () => {
          const waiting = hold ? new Promise<void>((resolve) => releases.set(id, resolve)) : Promise.resolve();
          send({ event: 'perform', id });
          await waiting;
          if (outcome !== 'succeeded') throw new Error('provider failure');
          return { number: 7 };
        },
        classifyError: () => outcome,
        reconcile: async () => {
          send({ event: 'reconcile', id });
          const completion: MutationCompletion = { state: outcome };
          if (outcome === 'succeeded') completion.result = { number: 7 };
          return completion;
        },
      });
    } else {
      if (!store) throw new TypeError('Storage fixture has no store');
      value = await callStore(store, method, args);
    }
    send({ id, ok: true, value });
  } catch (error) {
    if (!hasErrorFields(error)) throw error;
    const cause = error instanceof Error ? error.cause : undefined;
    send({
      id, ok: false,
      error: {
        code: error.code, status: error.status, message: error.message, current: error.current,
        cause: hasErrorFields(cause) ? { code: cause.code, message: cause.message } : undefined,
      },
    });
  } finally {
    releases.delete(id);
  }
});
send({ event: 'ready' });
