import { afterAll, beforeEach, expect, test } from 'bun:test';
import { createReusableFetch } from './reusable-fetch';
import { createResponseStore, forgetRelayResponses, responseStoreFor } from './response-store';

type StoreName = 'entries' | 'bodies';
interface FakeRequest<T> { result?: T; error: null; onsuccess: (() => void) | null }
interface FakeTransaction { objectStore: (name: StoreName) => ReturnType<typeof objectStore>; oncomplete: (() => void) | null }

const tables = { entries: new Map<IDBValidKey, unknown>(), bodies: new Map<IDBValidKey, unknown>() };

const request = <T>(value: () => T, settled = () => {}): FakeRequest<T> => {
  const created: FakeRequest<T> = { error: null, onsuccess: null };
  queueMicrotask(() => {
    created.result = value();
    created.onsuccess?.();
    settled();
  });
  return created;
};

const objectStore = (name: StoreName, begin: () => () => void) => {
  const rows = tables[name];
  const answer = <T>(value: () => T) => request(value, begin());
  return {
    get: (key: IDBValidKey) => answer(() => structuredClone(rows.get(key))),
    getAll: () => answer(() => [...rows.values()].map((row) => structuredClone(row))),
    getAllKeys: () => answer(() => [...rows.keys()]),
    put: (value: { id: string } | Uint8Array, key?: IDBValidKey) => answer(() => {
      rows.set(key ?? (value instanceof Uint8Array ? '' : value.id), structuredClone(value));
    }),
    delete: (key: IDBValidKey) => answer(() => { rows.delete(key); }),
  };
};

const database = {
  transaction: () => {
    let pending = 0;
    const settle = () => setImmediate(() => {
      pending -= 1;
      if (pending === 0) transaction.oncomplete?.();
    });
    const begin = () => {
      pending += 1;
      return settle;
    };
    const transaction: FakeTransaction = { objectStore: (name) => objectStore(name, begin), oncomplete: null };
    return transaction;
  },
};

const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
Object.defineProperty(globalThis, 'indexedDB', {
  configurable: true,
  value: { open: () => request(() => database) },
});
afterAll(() => {
  if (original) Object.defineProperty(globalThis, 'indexedDB', original);
  else Reflect.deleteProperty(globalThis, 'indexedDB');
});

beforeEach(() => {
  for (const rows of Object.values(tables)) rows.clear();
});

const page = (label: string) => ({
  key: 'list', path: '/api/session', gzip: false,
  headers: { 'content-type': 'application/json', etag: `"${label}"` },
  bytes: new TextEncoder().encode(JSON.stringify([label])),
});
const textOf = async (store: ReturnType<typeof createResponseStore>) => {
  const entry = store.find('list');
  const bytes = entry && await store.read(entry);
  return bytes ? new TextDecoder().decode(bytes) : null;
};

test('removing one server deletes its responses and keeps the others', async () => {
  const [removed, other] = [responseStoreFor('removed'), responseStoreFor('kept')];
  await Promise.all([removed.ready, other.ready]);
  await removed.save(page('first'));
  await other.save(page('second'));
  await forgetRelayResponses(['removed']);
  await removed.save(page('late answer'));

  expect(tables.entries.size).toBe(1);
  expect(tables.bodies.size).toBe(1);
  const [again, kept] = [createResponseStore('removed'), createResponseStore('kept')];
  await Promise.all([again.ready, kept.ready]);
  expect(await textOf(removed)).toBeNull();
  expect(await textOf(again)).toBeNull();
  expect(await textOf(kept)).toBe('["second"]');
});

test('bodies another window replaced do not pile up', async () => {
  const [first, second] = [createResponseStore('host'), createResponseStore('host')];
  await Promise.all([first.ready, second.ready]);
  await first.save(page('one'));
  await second.save(page('two'));
  await first.save(page('three'));
  const reopened = createResponseStore('host');
  await reopened.ready;
  expect(tables.bodies.size).toBe(1);
  expect(await textOf(reopened)).toBe('["three"]');
});

test('a confirmed response whose body is gone is fetched whole once', async () => {
  const store = createResponseStore('host');
  await store.ready;
  await store.save(page('one'));
  tables.bodies.clear();
  const statuses: number[] = [];
  const listRequest = { method: 'GET', path: '/api/session', query: '', headers: {}, body: null, signal: undefined };
  const body = new TextEncoder().encode('["one"]');
  const read = createReusableFetch({ ...store, find: () => store.find('list') }, async (_request, hooks = {}) => {
    const extra = hooks.prepare?.({ compact: false, knownChunks: { announce: () => ({ hashes: null, usable: false }), decode: async () => body }, send: () => {} });
    const status = extra?.['if-none-match'] ? 304 : 200;
    statuses.push(status);
    hooks.onHead?.(page('one').headers);
    return new Response(status === 304 ? null : body, { status });
  });
  expect(await (await read(listRequest)).text()).toBe('["one"]');
  expect(await (await read(listRequest)).text()).toBe('["one"]');
  expect(statuses).toEqual([304, 200, 200]);
});
