import { z } from 'zod';
import { delay } from '../timing/delay';
import { splitBody, type BodyChunks } from './body-chunks';

const DATABASE = 'openchamber-relay-responses';
const DATABASE_VERSION = 1;
const ENTRIES = 'entries';
const BODIES = 'bodies';
const RECORD_SCHEMA = 1;
const MAX_PERSISTED_BYTES = 16 * 1024 * 1024;
const MAX_PERSISTED_ENTRIES = 400;
const MAX_PERSISTED_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_MEMORY_BYTES = 6 * 1024 * 1024;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const USED_AT_STEP_MS = 60 * 60 * 1000;
const MIN_CHUNKED_BYTES = 4 * 1024;
const READY_LIMIT_MS = 2_000;

const PERSISTED_PATHS = new Set([
  '/api/agent',
  '/api/config/skills',
  '/api/openchamber/models-metadata',
  '/api/openchamber/session-index/children',
  '/api/session',
  '/api/session-folders',
  '/api/source-control/providers',
]);

const entrySchema = z.object({
  schema: z.literal(RECORD_SCHEMA),
  id: z.string(),
  serverId: z.string(),
  key: z.string(),
  path: z.string(),
  etag: z.string().nullable(),
  headers: z.record(z.string(), z.string()),
  bodyId: z.string(),
  gzip: z.boolean(),
  storedBytes: z.number(),
  chunks: z.object({ ends: z.array(z.number()), hashes: z.array(z.number()) }).nullable(),
  usedAt: z.number(),
});

export type StoredResponse = z.infer<typeof entrySchema>;

export interface ReceivedBody {
  key: string;
  path: string;
  headers: Record<string, string>;
  bytes: Uint8Array<ArrayBuffer>;
  gzip: boolean;
}

export interface ResponseStore {
  ready: Promise<void>;
  find(key: string): StoredResponse | undefined;
  sameRoute(path: string): StoredResponse[];
  touch(entry: StoredResponse): void;
  drop(entry: StoredResponse): void;
  read(entry: StoredResponse): Promise<Uint8Array<ArrayBuffer> | null>;
  save(body: ReceivedBody): Promise<void>;
  forget(): void;
}

const transformed = async (bytes: Uint8Array<ArrayBuffer>, transform: GenericTransformStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());

const gunzip = (bytes: Uint8Array<ArrayBuffer>) => transformed(bytes, new DecompressionStream('gzip'));

const requestResult = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error('Relay response store request failed.'));
});

const finished = (transaction: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error ?? new Error('Relay response store write aborted.'));
});

let databasePromise: Promise<IDBDatabase | null> | null = null;

const openDatabase = (): Promise<IDBDatabase | null> => {
  const factory = globalThis.indexedDB;
  if (!factory) return Promise.resolve(null);
  databasePromise ??= new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE, DATABASE_VERSION);
    } catch {
      return resolve(null);
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(ENTRIES, { keyPath: 'id' });
      request.result.createObjectStore(BODIES);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      database.onclose = () => { databasePromise = null; };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      resolve(null);
    };
    request.onblocked = () => resolve(null);
  });
  return databasePromise;
};

const removeStored = (transaction: IDBTransaction, entry: StoredResponse): void => {
  transaction.objectStore(ENTRIES).delete(entry.id);
  transaction.objectStore(BODIES).delete(entry.bodyId);
};

const prune = async (database: IDBDatabase): Promise<StoredResponse[]> => {
  const transaction = database.transaction([ENTRIES, BODIES], 'readwrite');
  const done = finished(transaction);
  const store = transaction.objectStore(ENTRIES);
  const kept: StoredResponse[] = [];
  const parsed: StoredResponse[] = [];
  for (const raw of await requestResult(store.getAll())) {
    const entry = entrySchema.safeParse(raw);
    if (entry.success) parsed.push(entry.data);
    else if (typeof raw?.id === 'string') store.delete(raw.id);
  }
  parsed.sort((left, right) => right.usedAt - left.usedAt);
  const oldest = Date.now() - MAX_PERSISTED_AGE_MS;
  let bytes = 0;
  for (const entry of parsed) {
    bytes += entry.storedBytes;
    if (entry.usedAt < oldest || bytes > MAX_PERSISTED_BYTES || kept.length >= MAX_PERSISTED_ENTRIES) removeStored(transaction, entry);
    else kept.push(entry);
  }
  const bodyIds = new Set<IDBValidKey>(kept.map(({ bodyId }) => bodyId));
  const bodies = transaction.objectStore(BODIES);
  for (const bodyId of await requestResult(bodies.getAllKeys())) if (!bodyIds.has(bodyId)) bodies.delete(bodyId);
  await done;
  return kept;
};

const chunksOf = async (bytes: Uint8Array<ArrayBuffer>, gzip: boolean): Promise<BodyChunks | null> => {
  const body = gzip ? await gunzip(bytes) : bytes;
  return body.length >= MIN_CHUNKED_BYTES ? splitBody(body) : null;
};

export const createResponseStore = (serverId: string): ResponseStore => {
  const entries = new Map<string, StoredResponse>();
  const bodies = new Map<string, Uint8Array<ArrayBuffer>>();
  let memoryBytes = 0;
  let persistedBytes = 0;
  let forgotten = false;

  const dropFromMemory = (entry: StoredResponse): void => {
    if (bodies.delete(entry.bodyId)) memoryBytes -= entry.storedBytes;
  };

  const keepInMemory = (entry: StoredResponse, bytes: Uint8Array<ArrayBuffer>): void => {
    bodies.set(entry.bodyId, bytes);
    memoryBytes += entry.storedBytes;
    if (memoryBytes <= MAX_MEMORY_BYTES) return;
    const held = [...entries.values()].filter(({ bodyId }) => bodies.has(bodyId)).sort((left, right) => left.usedAt - right.usedAt);
    for (const candidate of held) {
      if (memoryBytes <= MAX_MEMORY_BYTES) break;
      if (candidate === entry) continue;
      dropFromMemory(candidate);
      entries.delete(candidate.key);
    }
  };

  const persist = async (entry: StoredResponse, bytes: Uint8Array<ArrayBuffer>, replaced: StoredResponse | undefined): Promise<boolean> => {
    if (!PERSISTED_PATHS.has(entry.path)) return false;
    const database = await openDatabase();
    if (!database || forgotten) return false;
    try {
      const transaction = database.transaction([ENTRIES, BODIES], 'readwrite');
      const done = finished(transaction);
      if (replaced) removeStored(transaction, replaced);
      transaction.objectStore(ENTRIES).put(entry);
      transaction.objectStore(BODIES).put(bytes, entry.bodyId);
      await done;
      persistedBytes += entry.storedBytes - (replaced?.storedBytes ?? 0);
      if (persistedBytes > MAX_PERSISTED_BYTES * 1.25) {
        persistedBytes = (await prune(database)).reduce((total, { storedBytes }) => total + storedBytes, 0);
      }
      return true;
    } catch {
      return false;
    }
  };

  const loaded = (async () => {
    const database = await openDatabase();
    if (!database) return;
    for (const entry of await prune(database)) {
      if (forgotten) return;
      persistedBytes += entry.storedBytes;
      if (entry.serverId === serverId && !entries.has(entry.key)) entries.set(entry.key, entry);
    }
  })().catch(() => undefined);

  const ready = Promise.race([loaded, delay(READY_LIMIT_MS)]);

  return {
    ready,
    find: (key) => entries.get(key),
    sameRoute: (path) => [...entries.values()]
      .filter((entry) => entry.path === path && entry.chunks !== null)
      .sort((left, right) => right.usedAt - left.usedAt),
    touch(entry) {
      const now = Date.now();
      const persistTouch = PERSISTED_PATHS.has(entry.path) && now - entry.usedAt > USED_AT_STEP_MS;
      entry.usedAt = now;
      if (!persistTouch) return;
      void openDatabase().then(async (database) => {
        if (!database || forgotten) return;
        const store = database.transaction(ENTRIES, 'readwrite').objectStore(ENTRIES);
        const stored = entrySchema.safeParse(await requestResult(store.get(entry.id)));
        if (stored.success && stored.data.bodyId === entry.bodyId) store.put(entry);
      }).catch(() => undefined);
    },
    drop(entry) {
      dropFromMemory(entry);
      if (entries.get(entry.key) === entry) entries.delete(entry.key);
    },
    async read(entry) {
      let bytes = bodies.get(entry.bodyId);
      if (!bytes) {
        const database = await openDatabase();
        if (!database) return null;
        const stored: unknown = await requestResult(database.transaction(BODIES, 'readonly').objectStore(BODIES).get(entry.bodyId)).catch(() => null);
        if (!(stored instanceof Uint8Array) || !(stored.buffer instanceof ArrayBuffer)) return null;
        bytes = new Uint8Array(stored.buffer, stored.byteOffset, stored.byteLength);
      }
      return entry.gzip ? gunzip(bytes) : bytes;
    },
    async save({ key, path, headers, bytes, gzip }) {
      if (forgotten || bytes.length === 0 || bytes.length > MAX_BODY_BYTES) return;
      const etag = headers.etag ?? null;
      const chunks = await chunksOf(bytes, gzip);
      if (etag === null && chunks === null) return;
      const entry: StoredResponse = {
        schema: RECORD_SCHEMA,
        id: `${serverId}\n${key}`,
        serverId,
        key,
        path,
        etag,
        headers,
        bodyId: crypto.randomUUID(),
        gzip,
        storedBytes: bytes.length,
        chunks,
        usedAt: Date.now(),
      };
      const replaced = entries.get(key);
      if (await persist(entry, bytes, replaced)) entries.set(key, entry);
      else {
        entries.set(key, entry);
        keepInMemory(entry, bytes);
      }
      if (replaced) dropFromMemory(replaced);
    },
    forget() {
      forgotten = true;
      entries.clear();
      bodies.clear();
      memoryBytes = 0;
    },
  };
};

const stores = new Map<string, ResponseStore>();

export const responseStoreFor = (serverId: string): ResponseStore => {
  const existing = stores.get(serverId);
  if (existing) return existing;
  const store = createResponseStore(serverId);
  stores.set(serverId, store);
  return store;
};

export const forgetRelayResponses = async (serverIds: readonly string[]): Promise<void> => {
  if (serverIds.length === 0) return;
  for (const serverId of serverIds) {
    stores.get(serverId)?.forget();
    stores.delete(serverId);
  }
  const database = await Promise.race([openDatabase(), delay(READY_LIMIT_MS).then(() => null)]);
  if (!database) return;
  try {
    const transaction = database.transaction([ENTRIES, BODIES], 'readwrite');
    const done = finished(transaction);
    for (const raw of await requestResult(transaction.objectStore(ENTRIES).getAll())) {
      const entry = entrySchema.safeParse(raw);
      if (entry.success && serverIds.includes(entry.data.serverId)) removeStored(transaction, entry.data);
    }
    await done;
  } catch {
    return;
  }
};
