// The databases of the host IndexedDB in memory, and their durable copy on disk through
// openchamber-native's IdbFiles (ext/openchamber-native/src/idb_files.rs).
//
// Each database lives in memory once per VM (`backingFor`), its records sorted by key,
// each index sorted by (index key, primary key). Every committed read-write or
// version-change transaction becomes one frame of operations (`Op`) that IdbFiles appends
// and syncs before the transaction reports complete; a failed write aborts the
// transaction and rolls its changes back, so nothing reports success that is not on
// disk. Opening a database replays its frames. When the file has grown to twice the
// data it holds, a snapshot of the committed state replaces it.
//
// Several VMs (windows) may hold the same database. Before transactions start on an idle
// database, the frames other VMs appended since are read and applied; a commit names the
// file position it last saw, and IdbFiles refuses it (ERR_IDB_STALE) when another VM
// wrote in between: that transaction aborts with UnknownError and the next transaction
// rereads the file. A transaction that started before another VM's commit can read data
// that commit replaced; it can never write over it.
//
// A failed append that IdbFiles could not cut back off the file (ERR_IDB_UNCERTAIN) may
// still be in it, so the next read could replay a transaction reported as aborted. The
// database then refuses every further write in this VM, and the next open of its name
// reads the file anew, so what callers see again matches the disk.

import * as native from "openchamber-native";

import { type Clone, cloneSize, Reader, readValue, revive, Writer, writeValue } from "./clone";
import { compare, extractKey, fromKey, type Key, type KeyPath, requireKey } from "./keys";

type Position = { file: string; end: number; durable?: boolean };

/** IdbFiles could not undo a failed append: the file may hold it (idb_files.rs). */
const UNCERTAIN = "ERR_IDB_UNCERTAIN";

/**
 * The code of a native rejection (`ERR_IDB_STALE`, ...). A native module's error carries it
 * as `code`; a stand-in's error crosses the test bridge with its message only, which names
 * the code, so the code is read from there when `code` is missing.
 */
export function nativeCode(cause: unknown): string | null {
  if (!(cause instanceof Error)) return null;
  if ("code" in cause && cause.code !== undefined && cause.code !== null) return String(cause.code);
  return /\bERR_[A-Z_]+\b/.exec(cause.message)?.[0] ?? null;
}

const warnUnsynced = (name: string, position: Position) => {
  if (position.durable === false) console.error(`IndexedDB wrote "${name}" but could not sync its directory: the write may not survive a power loss`);
};

export type Files = {
  read(name: string, file: string, offset: number): Promise<unknown>;
  append(name: string, file: string, offset: number, payload: Uint8Array): Promise<Position>;
  replace(name: string, file: string, offset: number, payload: Uint8Array): Promise<Position>;
  remove(name: string): Promise<boolean>;
  names(): Promise<string[]>;
};

const exported = (native as unknown as { IdbFiles?: Partial<Files> }).IdbFiles;

/** openchamber-native's IdbFiles, when this build has it. */
export const files: Files | undefined = exported && (["read", "append", "replace", "remove", "names"] as const).every((name) => typeof exported[name] === "function") ? (exported as Files) : undefined;

/** Bytes from a native answer: a Uint8Array, or the JSON form a test stand-in gives. */
export function bytesOf(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (value && typeof value === "object") return Uint8Array.from(Object.values(value as Record<string, number>));
  throw new TypeError("IdbFiles answered without bytes");
}

export type Entry = { readonly key: Key; readonly value: Clone; readonly index: Map<string, Key[]> };
export type IndexEntry = { readonly key: Key; readonly primary: Key };
export type IndexData = { readonly name: string; readonly keyPath: KeyPath; readonly unique: boolean; readonly multiEntry: boolean; readonly entries: IndexEntry[] };
export type StoreData = {
  readonly name: string;
  readonly keyPath: KeyPath | null;
  readonly autoIncrement: boolean;
  generator: number;
  records: Entry[];
  readonly indexes: Map<string, IndexData>;
};

export type Op =
  | { t: "reset" }
  | { t: "version"; version: number }
  | { t: "createStore"; name: string; keyPath: KeyPath | null; autoIncrement: boolean }
  | { t: "deleteStore"; name: string }
  | { t: "createIndex"; store: string; name: string; keyPath: KeyPath; unique: boolean; multiEntry: boolean }
  | { t: "deleteIndex"; store: string; name: string }
  | { t: "put"; store: string; key: Key; value: Clone }
  | { t: "delete"; store: string; key: Key }
  | { t: "clear"; store: string }
  | { t: "generator"; store: string; next: number };

export type Undo = () => void;

/** The smallest index whose item `before` is false for (`before` is true, then false). */
export function firstNotBefore<T>(list: readonly T[], before: (item: T) => boolean): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (before(list[middle])) low = middle + 1;
    else high = middle;
  }
  return low;
}

const indexOrder = (entry: IndexEntry, key: Key, primary: Key) => compare(entry.key, key) || compare(entry.primary, primary);

export function findRecord(store: StoreData, key: Key): { at: number; entry: Entry | undefined } {
  const at = firstNotBefore(store.records, (entry) => compare(entry.key, key) < 0);
  const entry = store.records[at];
  return { at, entry: entry && compare(entry.key, key) === 0 ? entry : undefined };
}

function addIndexEntries(store: StoreData, entry: Entry) {
  for (const index of store.indexes.values()) {
    for (const key of entry.index.get(index.name) ?? []) {
      const at = firstNotBefore(index.entries, (item) => indexOrder(item, key, entry.key) < 0);
      index.entries.splice(at, 0, { key, primary: entry.key });
    }
  }
}

function removeIndexEntries(store: StoreData, entry: Entry) {
  for (const index of store.indexes.values()) {
    for (const key of entry.index.get(index.name) ?? []) {
      const at = firstNotBefore(index.entries, (item) => indexOrder(item, key, entry.key) < 0);
      const found = index.entries[at];
      if (found && indexOrder(found, key, entry.key) === 0) index.entries.splice(at, 1);
    }
  }
}

function keysFor(index: Pick<IndexData, "keyPath" | "multiEntry">, value: unknown): Key[] {
  const key = extractKey(value, index.keyPath, index.multiEntry);
  if (key === null || key === undefined) return [];
  return index.multiEntry && Array.isArray(key) && !Array.isArray(index.keyPath) ? key : [key];
}

/** Each index's keys for a stored value. */
export function indexKeysFor(store: StoreData, value: Clone): Map<string, Key[]> {
  const keys = new Map<string, Key[]>();
  if (store.indexes.size === 0) return keys;
  const plain = revive(value);
  for (const index of store.indexes.values()) keys.set(index.name, keysFor(index, plain));
  return keys;
}

/** The name of a unique index `key`'s entry would collide in, or null. */
export function uniqueConflict(store: StoreData, key: Key, keys: Map<string, Key[]>): string | null {
  for (const index of store.indexes.values()) {
    if (!index.unique) continue;
    for (const indexKey of keys.get(index.name) ?? []) {
      const at = firstNotBefore(index.entries, (item) => compare(item.key, indexKey) < 0);
      for (let i = at; i < index.entries.length && compare(index.entries[i].key, indexKey) === 0; i++) {
        if (compare(index.entries[i].primary, key) !== 0) return index.name;
      }
    }
  }
  return null;
}

export function putRecord(store: StoreData, key: Key, value: Clone, keys = indexKeysFor(store, value)): Undo {
  const entry: Entry = { key, value, index: keys };
  const { at, entry: old } = findRecord(store, key);
  if (old) {
    removeIndexEntries(store, old);
    store.records[at] = entry;
  } else {
    store.records.splice(at, 0, entry);
  }
  addIndexEntries(store, entry);
  return () => {
    const found = findRecord(store, key);
    removeIndexEntries(store, entry);
    if (old) {
      store.records[found.at] = old;
      addIndexEntries(store, old);
    } else if (found.entry) {
      store.records.splice(found.at, 1);
    }
  };
}

export function deleteRecord(store: StoreData, key: Key): Undo | null {
  const { at, entry } = findRecord(store, key);
  if (!entry) return null;
  removeIndexEntries(store, entry);
  store.records.splice(at, 1);
  return () => {
    store.records.splice(findRecord(store, key).at, 0, entry);
    addIndexEntries(store, entry);
  };
}

export function clearStore(store: StoreData): Undo {
  const records = store.records;
  const indexed = [...store.indexes.values()].map((index) => [index, index.entries.splice(0)] as const);
  store.records = [];
  return () => {
    store.records = records;
    for (const [index, entries] of indexed) index.entries.splice(0, index.entries.length, ...entries);
  };
}

export function setGenerator(store: StoreData, next: number): Undo {
  const previous = store.generator;
  store.generator = next;
  return () => {
    store.generator = previous;
  };
}

/** Adds an index over the store's records; `conflict` when a unique one finds a duplicate. */
export function createIndex(store: StoreData, name: string, keyPath: KeyPath, unique: boolean, multiEntry: boolean): { undo: Undo; conflict: boolean } {
  const index: IndexData = { name, keyPath, unique, multiEntry, entries: [] };
  let conflict = false;
  for (const entry of store.records) {
    const keys = keysFor(index, revive(entry.value));
    entry.index.set(name, keys);
    for (const key of keys) {
      const at = firstNotBefore(index.entries, (item) => indexOrder(item, key, entry.key) < 0);
      if (unique && index.entries.some((item) => compare(item.key, key) === 0)) conflict = true;
      index.entries.splice(at, 0, { key, primary: entry.key });
    }
  }
  store.indexes.set(name, index);
  return {
    conflict,
    undo: () => {
      store.indexes.delete(name);
      for (const entry of store.records) entry.index.delete(name);
    },
  };
}

export function deleteIndex(store: StoreData, name: string): Undo {
  const index = store.indexes.get(name);
  const keys = store.records.map((entry) => [entry, entry.index.get(name)] as const);
  store.indexes.delete(name);
  for (const entry of store.records) entry.index.delete(name);
  return () => {
    if (!index) return;
    store.indexes.set(name, index);
    for (const [entry, list] of keys) if (list) entry.index.set(name, list);
  };
}

export function emptyStore(name: string, keyPath: KeyPath | null, autoIncrement: boolean): StoreData {
  return { name, keyPath, autoIncrement, generator: 1, records: [], indexes: new Map() };
}

const OpTag = { reset: 0, version: 1, createStore: 2, deleteStore: 3, createIndex: 4, deleteIndex: 5, put: 6, delete: 7, clear: 8, generator: 9 } as const;

const writeKey = (writer: Writer, key: Key) => writeValue(writer, fromKey(key));
const readKey = (reader: Reader) => requireKey(readValue(reader));

async function writeClone(writer: Writer, value: Clone) {
  writer.bytes(value.bytes);
  writer.u32(value.blobs.length);
  for (const blob of value.blobs) {
    const file = blob instanceof File;
    writer.u8(file ? 1 : 0);
    writer.string(blob.type);
    writer.string(file ? blob.name : "");
    writer.f64(file ? blob.lastModified : 0);
    writer.bytes(new Uint8Array(await blob.arrayBuffer()));
  }
}

function readClone(reader: Reader): Clone {
  const bytes = reader.bytes();
  const count = reader.u32();
  const blobs: Blob[] = [];
  for (let i = 0; i < count; i++) {
    const file = reader.u8() === 1;
    const type = reader.string();
    const name = reader.string();
    const lastModified = reader.f64();
    const data = reader.bytes();
    blobs.push(file ? new File([data], name, { type, lastModified }) : new Blob([data], { type }));
  }
  return { bytes, blobs };
}

/** One frame's bytes; reads the Blobs' bytes, hence async. */
export async function encodeFrame(ops: readonly Op[]): Promise<Uint8Array> {
  const writer = new Writer();
  writer.u32(ops.length);
  for (const op of ops) {
    writer.u8(OpTag[op.t]);
    switch (op.t) {
      case "reset": break;
      case "version": writer.f64(op.version); break;
      case "createStore": writer.string(op.name); writeValue(writer, op.keyPath); writer.u8(op.autoIncrement ? 1 : 0); break;
      case "deleteStore": writer.string(op.name); break;
      case "createIndex": writer.string(op.store); writer.string(op.name); writeValue(writer, op.keyPath); writer.u8((op.unique ? 1 : 0) | (op.multiEntry ? 2 : 0)); break;
      case "deleteIndex": writer.string(op.store); writer.string(op.name); break;
      case "put": writer.string(op.store); writeKey(writer, op.key); await writeClone(writer, op.value); break;
      case "delete": writer.string(op.store); writeKey(writer, op.key); break;
      case "clear": writer.string(op.store); break;
      case "generator": writer.string(op.store); writer.f64(op.next); break;
    }
  }
  return writer.finish();
}

export function decodeFrame(bytes: Uint8Array): Op[] {
  const reader = new Reader(bytes);
  const count = reader.u32();
  const ops: Op[] = [];
  for (let i = 0; i < count; i++) {
    const tag = reader.u8();
    switch (tag) {
      case OpTag.reset: ops.push({ t: "reset" }); break;
      case OpTag.version: ops.push({ t: "version", version: reader.f64() }); break;
      case OpTag.createStore: ops.push({ t: "createStore", name: reader.string(), keyPath: readValue(reader) as KeyPath | null, autoIncrement: reader.u8() === 1 }); break;
      case OpTag.deleteStore: ops.push({ t: "deleteStore", name: reader.string() }); break;
      case OpTag.createIndex: {
        const store = reader.string();
        const name = reader.string();
        const keyPath = readValue(reader) as KeyPath;
        const options = reader.u8();
        ops.push({ t: "createIndex", store, name, keyPath, unique: (options & 1) !== 0, multiEntry: (options & 2) !== 0 });
        break;
      }
      case OpTag.deleteIndex: ops.push({ t: "deleteIndex", store: reader.string(), name: reader.string() }); break;
      case OpTag.put: ops.push({ t: "put", store: reader.string(), key: readKey(reader), value: readClone(reader) }); break;
      case OpTag.delete: ops.push({ t: "delete", store: reader.string(), key: readKey(reader) }); break;
      case OpTag.clear: ops.push({ t: "clear", store: reader.string() }); break;
      case OpTag.generator: ops.push({ t: "generator", store: reader.string(), next: reader.f64() }); break;
      default: throw new RangeError(`An IndexedDB frame holds an unknown operation ${tag}`);
    }
  }
  return ops;
}

/** What the scheduler needs of a transaction. */
export type Scheduled = {
  readonly mode: "readonly" | "readwrite" | "versionchange";
  readonly scope: ReadonlySet<string>;
  start(): void;
};

/** Whether two transactions may not run at once. */
const conflicts = (a: Scheduled, b: Scheduled) => {
  if (a.mode === "versionchange" || b.mode === "versionchange") return true;
  if (a.mode === "readonly" && b.mode === "readonly") return false;
  for (const name of a.scope) if (b.scope.has(name)) return true;
  return false;
};

/** A connection as the database sees it. */
export type Connected = { readonly closed: boolean };

/** Compaction waits until the file is at least this big. */
const COMPACT_FROM = 1024 * 1024;

const hex = (bytes: Uint8Array) => [...bytes].reverse().map((b) => b.toString(16).padStart(2, "0")).join("");

export class Backing {
  version = 0;
  stores = new Map<string, StoreData>();
  file = "";
  end = 0;
  readonly connections = new Set<Connected>();
  readonly #queue: Scheduled[] = [];
  readonly running = new Set<Scheduled>();
  #disk: Promise<unknown> = Promise.resolve();
  #opens: Promise<unknown> = Promise.resolve();
  #pumping = false;
  #pumpAgain = false;
  #closeWaiters = new Set<() => void>();
  /** Why this copy no longer writes: the file's state after a failed append is unknown. */
  #poisoned: string | null = null;

  constructor(readonly name: string) {}

  /** Runs disk work after the database's earlier disk work. */
  #serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#disk.then(work, work);
    this.#disk = next.catch(() => undefined);
    return next;
  }

  /** Runs opens and deletes of this database one at a time. */
  exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#opens.then(work, work);
    this.#opens = next.catch(() => undefined);
    return next;
  }

  #apply(op: Op) {
    switch (op.t) {
      case "reset":
        this.version = 0;
        this.stores = new Map();
        return;
      case "version":
        this.version = op.version;
        return;
      case "createStore":
        this.stores.set(op.name, emptyStore(op.name, op.keyPath, op.autoIncrement));
        return;
      case "deleteStore":
        this.stores.delete(op.name);
        return;
    }
    const store = this.stores.get(op.store);
    if (!store) throw new RangeError(`An IndexedDB frame names a missing object store ${op.store}`);
    switch (op.t) {
      case "createIndex": createIndex(store, op.name, op.keyPath, op.unique, op.multiEntry); return;
      case "deleteIndex": deleteIndex(store, op.name); return;
      case "put": putRecord(store, op.key, op.value); return;
      case "delete": deleteRecord(store, op.key); return;
      case "clear": clearStore(store); return;
      case "generator": store.generator = op.next; return;
    }
  }

  /** Applies IdbFiles.read's answer (idb_files.rs `read_at`). */
  #take(answer: Uint8Array) {
    const view = new DataView(answer.buffer, answer.byteOffset, answer.byteLength);
    const whole = view.getUint8(0) === 1;
    const id = answer.subarray(1, 9);
    const end = view.getUint32(9, true) + view.getUint32(13, true) * 2 ** 32;
    if (whole) {
      this.version = 0;
      this.stores = new Map();
    }
    for (let at = 17; at < answer.length; ) {
      const length = view.getUint32(at, true);
      for (const op of decodeFrame(answer.subarray(at + 4, at + 4 + length))) this.#apply(op);
      at += 4 + length;
    }
    this.file = id.every((b) => b === 0) ? "" : hex(id);
    this.end = end;
  }

  /** Reads the whole file. */
  load(): Promise<void> {
    return this.#serial(async () => {
      if (!files) throw new Error("IndexedDB has no native store in this build");
      this.#take(bytesOf(await files.read(this.name, "", 0)));
    });
  }

  /** Reads what other VMs wrote since, while nothing here runs. */
  refresh(): Promise<void> {
    return this.#serial(async () => {
      if (!files || this.running.size > 0) return;
      this.#take(bytesOf(await files.read(this.name, this.file, this.end)));
    });
  }

  /** Writes one committed transaction; rejects when it is not on disk. */
  append(ops: readonly Op[]): Promise<void> {
    return this.#serial(async () => {
      if (!files) throw new Error("IndexedDB has no native store in this build");
      if (this.#poisoned) throw Object.assign(new Error(this.#poisoned), { code: UNCERTAIN });
      let position: Position;
      try {
        position = await files.append(this.name, this.file, this.end, await encodeFrame(ops));
      } catch (error) {
        if (nativeCode(error) === UNCERTAIN) {
          this.#poisoned = `the database "${this.name}" may hold a write that failed; reopen it`;
          forget(this);
        }
        throw error;
      }
      warnUnsynced(this.name, position);
      this.file = position.file;
      this.end = position.end;
    });
  }

  /** Removes the file and forgets the data. */
  remove(): Promise<void> {
    return this.#serial(async () => {
      if (!files) throw new Error("IndexedDB has no native store in this build");
      await files.remove(this.name);
      this.version = 0;
      this.stores = new Map();
      this.file = "";
      this.end = 0;
    });
  }

  /** Replaces the file with a snapshot once it holds mostly replaced data. */
  compact(): Promise<void> {
    return this.#serial(async () => {
      if (!files || this.#poisoned || this.running.size > 0 || this.end < COMPACT_FROM) return;
      let live = 0;
      for (const store of this.stores.values()) for (const entry of store.records) live += cloneSize(entry.value);
      if (this.end < live * 2) return;
      // Captured now, while no transaction holds uncommitted changes.
      const ops: Op[] = [{ t: "reset" }, { t: "version", version: this.version }];
      for (const store of this.stores.values()) {
        ops.push({ t: "createStore", name: store.name, keyPath: store.keyPath, autoIncrement: store.autoIncrement });
        if (store.autoIncrement) ops.push({ t: "generator", store: store.name, next: store.generator });
        for (const index of store.indexes.values()) ops.push({ t: "createIndex", store: store.name, name: index.name, keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry });
        for (const entry of store.records) ops.push({ t: "put", store: store.name, key: entry.key, value: entry.value });
      }
      const file = this.file;
      const end = this.end;
      try {
        const position = await files.replace(this.name, file, end, await encodeFrame(ops));
        warnUnsynced(this.name, position);
        if (this.file === file && this.end === end) {
          this.file = position.file;
          this.end = position.end;
        }
      } catch (error) {
        // The log stays as it was and stays valid; compaction is tried again later.
        console.error(`IndexedDB could not compact "${this.name}"`, error);
      }
    });
  }

  schedule(transaction: Scheduled): void {
    this.#queue.push(transaction);
    void this.#pump();
  }

  /** A transaction ended (committed, aborted, or never started). */
  finish(transaction: Scheduled): void {
    this.running.delete(transaction);
    const at = this.#queue.indexOf(transaction);
    if (at >= 0) this.#queue.splice(at, 1);
    void this.#pump();
  }

  async #pump(): Promise<void> {
    if (this.#pumping) {
      this.#pumpAgain = true;
      return;
    }
    this.#pumping = true;
    try {
      do {
        this.#pumpAgain = false;
        const blocked: Scheduled[] = [];
        const startable: Scheduled[] = [];
        for (const transaction of this.#queue) {
          const busy = [...this.running, ...startable, ...blocked];
          (busy.some((other) => conflicts(other, transaction)) ? blocked : startable).push(transaction);
        }
        if (startable.length === 0) continue;
        if (this.running.size === 0) await this.refresh().catch((error) => console.error(`IndexedDB could not reread "${this.name}"`, error));
        for (const transaction of startable) {
          const at = this.#queue.indexOf(transaction);
          if (at < 0) continue;
          this.#queue.splice(at, 1);
          this.running.add(transaction);
          transaction.start();
        }
      } while (this.#pumpAgain);
    } finally {
      this.#pumping = false;
    }
  }

  /** Resolves once every connection in `others` has closed. */
  untilClosed(others: readonly Connected[]): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (others.every((connection) => connection.closed)) {
          this.#closeWaiters.delete(check);
          resolve();
        }
      };
      this.#closeWaiters.add(check);
      check();
    });
  }

  closed(connection: Connected): void {
    this.connections.delete(connection);
    for (const check of [...this.#closeWaiters]) check();
  }
}

const backings = new Map<string, Promise<Backing>>();
const owners = new Map<string, Backing>();

/** Drops `backing` from the cache, so the next open of its name reads the file anew. */
function forget(backing: Backing) {
  if (owners.get(backing.name) !== backing) return;
  owners.delete(backing.name);
  backings.delete(backing.name);
}

/** The database `name` in this VM, read from disk the first time. */
export function backingFor(name: string): Promise<Backing> {
  const known = backings.get(name);
  if (known) return known;
  const backing = new Backing(name);
  const loading = backing.load().then(() => backing);
  backings.set(name, loading);
  owners.set(name, backing);
  loading.catch(() => forget(backing));
  return loading;
}
