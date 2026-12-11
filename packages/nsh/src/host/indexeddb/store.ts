import { type Clone, type Cloneable, clone, isString, revive } from "./clone";
import {
  clearStore,
  createIndex as addIndex,
  deleteIndex as dropIndex,
  deleteRecord,
  type Entry,
  findRecord,
  firstNotBefore,
  type IndexData,
  type IndexEntry,
  indexKeysFor,
  putRecord,
  setGenerator,
  type StoreData,
  uniqueConflict,
} from "./backing";
import {
  aboveLower,
  belowUpper,
  type Bounds,
  canInject,
  compare,
  extractKey,
  fromKey,
  inject,
  inRange,
  isNumberKey,
  type Key,
  type KeyInput,
  type KeyOutput,
  type KeyPath,
  type KeyQuery,
  rangeOf,
  readKeyPath,
  requireKey,
} from "./keys";
import { domError, listOf, type NameList, Request, type RequestSource, type Transaction } from "./transaction";

export type Direction = "next" | "nextunique" | "prev" | "prevunique";

const DIRECTIONS: readonly Direction[] = ["next", "nextunique", "prev", "prevunique"];

const MAX_GENERATED = 2 ** 53;

const copyPath = (path: KeyPath): KeyPath => (isString(path) ? path : [...path]);

const countOf = (count: number | undefined): number | undefined => {
  if (count === undefined) return undefined;
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || n > 2 ** 32 - 1) throw new TypeError("count is out of range");
  return n === 0 ? undefined : n;
};

const directionOf = (direction: Direction | undefined): Direction => {
  const value = String(direction ?? "next");
  const known = DIRECTIONS.find((item) => item === value);
  if (known === undefined) throw new TypeError(`"${value}" is not a cursor direction`);
  return known;
};

function recordsIn(store: StoreData, range: Bounds): Entry[] {
  const start = firstNotBefore(store.records, (entry) => !aboveLower(range, entry.key));
  const out: Entry[] = [];
  for (let i = start; i < store.records.length && belowUpper(range, store.records[i].key); i++) out.push(store.records[i]);
  return out;
}

function indexEntriesIn(index: IndexData, range: Bounds): IndexEntry[] {
  const start = firstNotBefore(index.entries, (entry) => !aboveLower(range, entry.key));
  const out: IndexEntry[] = [];
  for (let i = start; i < index.entries.length && belowUpper(range, index.entries[i].key); i++) out.push(index.entries[i]);
  return out;
}

export class Store {
  readonly #tx: Transaction;
  readonly #name: string;
  readonly #indexes = new Map<string, Index>();

  constructor(tx: Transaction, name: string) {
    this.#tx = tx;
    this.#name = name;
  }

  get #data(): StoreData {
    return this.#tx.store(this.#name);
  }

  data(): StoreData {
    return this.#data;
  }

  get name(): string {
    return this.#name;
  }

  get keyPath(): KeyPath | null {
    const path = this.#data.keyPath;
    return path === null ? null : copyPath(path);
  }

  get autoIncrement(): boolean {
    return this.#data.autoIncrement;
  }

  get indexNames(): NameList {
    return listOf(this.#data.indexes.keys());
  }

  get transaction(): Transaction {
    return this.#tx;
  }

  put(value: Cloneable, key?: KeyInput): Request<KeyOutput> {
    return this.#write(value, key, false, this);
  }

  add(value: Cloneable, key?: KeyInput): Request<KeyOutput> {
    return this.#write(value, key, true, this);
  }

  #write(value: Cloneable, key: KeyInput | undefined, noOverwrite: boolean, source: RequestSource): Request<KeyOutput> {
    const data = this.#data;
    this.#tx.check(true);
    if (data.keyPath !== null && key !== undefined) throw domError("DataError", "The object store uses in-line keys and a key was given.");
    if (data.keyPath === null && !data.autoIncrement && key === undefined) throw domError("DataError", "The object store uses out-of-line keys and no key was given.");
    let given: Key | null = key === undefined ? null : requireKey(key);
    const stored = clone(value);
    if (data.keyPath !== null) {
      const plain = revive(stored);
      const extracted = extractKey(plain, data.keyPath);
      if (extracted === null) throw domError("DataError", "The key path gives no valid key.");
      if (extracted === undefined) {
        if (!data.autoIncrement || !isString(data.keyPath)) throw domError("DataError", "The key path gives no key.");
        if (!canInject(plain, data.keyPath)) throw domError("DataError", "A generated key cannot be set on the value.");
      } else {
        given = extracted;
      }
    }
    return this.#tx.request(source, () => this.#store(this.#data, given, stored, noOverwrite));
  }

  #store(data: StoreData, given: Key | null, stored: Clone, noOverwrite: boolean): KeyOutput {
    let key = given;
    let value = stored;
    if (key === null) {
      if (data.generator > MAX_GENERATED) throw domError("ConstraintError", "The key generator is exhausted.");
      key = data.generator;
      this.#tx.record(setGenerator(data, data.generator + 1), { t: "generator", store: data.name, next: data.generator + 1 });
      if (data.keyPath !== null && isString(data.keyPath)) {
        const plain = revive(stored);
        inject(plain, data.keyPath, key);
        value = clone(plain);
      }
    } else if (data.autoIncrement && isNumberKey(key) && key >= data.generator) {
      const next = Math.min(Math.floor(key) + 1, MAX_GENERATED + 1);
      this.#tx.record(setGenerator(data, next), { t: "generator", store: data.name, next });
    }
    if (noOverwrite && findRecord(data, key).entry) throw domError("ConstraintError", "A record with this key already exists.");
    const keys = indexKeysFor(data, value);
    const conflict = uniqueConflict(data, key, keys);
    if (conflict !== null) throw domError("ConstraintError", `The unique index "${conflict}" already holds this key.`);
    this.#tx.record(putRecord(data, key, value, keys), { t: "put", store: data.name, key, value });
    return fromKey(key);
  }

  updateAt(key: Key, value: Cloneable, source: Cursor): Request<KeyOutput> {
    const data = this.#data;
    if (data.keyPath !== null) {
      const extracted = extractKey(revive(clone(value)), data.keyPath);
      if (extracted === null || extracted === undefined || compare(extracted, key) !== 0) throw domError("DataError", "The value's key differs from the cursor's.");
      return this.#write(value, undefined, false, source);
    }
    return this.#write(value, fromKey(key), false, source);
  }

  removeRange(range: Bounds): undefined {
    const data = this.#data;
    for (const entry of recordsIn(data, range)) {
      const undo = deleteRecord(data, entry.key);
      if (undo) this.#tx.record(undo, { t: "delete", store: data.name, key: entry.key });
    }
    return undefined;
  }

  delete(query: KeyQuery): Request<undefined> {
    this.data();
    this.#tx.check(true);
    const range = rangeOf(query, false);
    return this.#tx.request(this, () => this.removeRange(range));
  }

  clear(): Request<undefined> {
    this.data();
    this.#tx.check(true);
    return this.#tx.request(this, () => {
      const data = this.#data;
      this.#tx.record(clearStore(data), { t: "clear", store: data.name });
      return undefined;
    });
  }

  get(query: KeyQuery): Request<Cloneable> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, false);
    return this.#tx.request(this, (): Cloneable => {
      const entry = recordsIn(this.#data, range)[0];
      return entry ? revive(entry.value) : undefined;
    });
  }

  getKey(query: KeyQuery): Request<KeyOutput | undefined> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, false);
    return this.#tx.request(this, () => {
      const entry = recordsIn(this.#data, range)[0];
      return entry ? fromKey(entry.key) : undefined;
    });
  }

  getAll(query?: KeyQuery, count?: number): Request<Cloneable[]> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, true);
    const limit = countOf(count);
    return this.#tx.request(this, () => recordsIn(this.#data, range).slice(0, limit).map((entry) => revive(entry.value)));
  }

  getAllKeys(query?: KeyQuery, count?: number): Request<KeyOutput[]> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, true);
    const limit = countOf(count);
    return this.#tx.request(this, () => recordsIn(this.#data, range).slice(0, limit).map((entry) => fromKey(entry.key)));
  }

  count(query?: KeyQuery): Request<number> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, true);
    return this.#tx.request(this, () => recordsIn(this.#data, range).length);
  }

  openCursor(query?: KeyQuery, direction?: Direction): Request<CursorWithValue | null> {
    const range = rangeOf(query, true);
    const order = directionOf(direction);
    return openCursor<CursorWithValue>(this, this.#tx, (request) => new CursorWithValue(this, this.#tx, request, range, order));
  }

  openKeyCursor(query?: KeyQuery, direction?: Direction): Request<Cursor | null> {
    const range = rangeOf(query, true);
    const order = directionOf(direction);
    return openCursor<Cursor>(this, this.#tx, (request) => new Cursor(this, this.#tx, request, range, order));
  }

  index(name: string): Index {
    if (this.#tx.finished) throw domError("InvalidStateError", "The transaction has finished.");
    const index = this.#data.indexes.get(name);
    if (!index) throw domError("NotFoundError", `There is no index "${name}".`);
    const known = this.#indexes.get(name);
    if (known) return known;
    const made = new Index(this, this.#tx, name);
    this.#indexes.set(name, made);
    return made;
  }

  createIndex(name: string, keyPath: KeyPath, options: { unique?: boolean; multiEntry?: boolean } = {}): Index {
    const data = this.#data;
    if (this.#tx.mode !== "versionchange") throw domError("InvalidStateError", "Indexes are made in a version change transaction.");
    this.#tx.check(false);
    if (data.indexes.has(name)) throw domError("ConstraintError", `The index "${name}" already exists.`);
    const path = readKeyPath(keyPath);
    const unique = Boolean(options.unique);
    const multiEntry = Boolean(options.multiEntry);
    if (multiEntry && !isString(path)) throw domError("InvalidAccessError", "A multiEntry index takes one key path.");
    const { undo, conflict } = addIndex(data, name, path, unique, multiEntry);
    this.#tx.record(undo, { t: "createIndex", store: data.name, name, keyPath: path, unique, multiEntry });
    if (conflict) setTimeout(() => this.#tx.abortWith(domError("ConstraintError", `The records break the unique index "${name}".`)), 0);
    return this.index(name);
  }

  deleteIndex(name: string): void {
    const data = this.#data;
    if (this.#tx.mode !== "versionchange") throw domError("InvalidStateError", "Indexes are deleted in a version change transaction.");
    this.#tx.check(false);
    if (!data.indexes.has(name)) throw domError("NotFoundError", `There is no index "${name}".`);
    this.#tx.record(dropIndex(data, name), { t: "deleteIndex", store: data.name, name });
    this.#indexes.delete(name);
  }
}

export class Index {
  readonly #store: Store;
  readonly #tx: Transaction;
  readonly #name: string;

  constructor(store: Store, tx: Transaction, name: string) {
    this.#store = store;
    this.#tx = tx;
    this.#name = name;
  }

  data(): IndexData {
    const index = this.#store.data().indexes.get(this.#name);
    if (!index) throw domError("InvalidStateError", `The index "${this.#name}" was deleted.`);
    return index;
  }

  get name(): string {
    return this.#name;
  }

  get objectStore(): Store {
    return this.#store;
  }

  get keyPath(): KeyPath {
    return copyPath(this.data().keyPath);
  }

  get unique(): boolean {
    return this.data().unique;
  }

  get multiEntry(): boolean {
    return this.data().multiEntry;
  }

  #read<T>(query: KeyQuery, optional: boolean, read: (entries: IndexEntry[]) => T): Request<T> {
    this.data();
    this.#tx.check(false);
    const range = rangeOf(query, optional);
    return this.#tx.request(this, () => read(indexEntriesIn(this.data(), range)));
  }

  #value(entry: IndexEntry): Cloneable {
    const record = findRecord(this.#store.data(), entry.primary).entry;
    return record ? revive(record.value) : undefined;
  }

  get(query: KeyQuery): Request<Cloneable> {
    return this.#read(query, false, (entries): Cloneable => (entries[0] ? this.#value(entries[0]) : undefined));
  }

  getKey(query: KeyQuery): Request<KeyOutput | undefined> {
    return this.#read(query, false, (entries) => (entries[0] ? fromKey(entries[0].primary) : undefined));
  }

  getAll(query?: KeyQuery, count?: number): Request<Cloneable[]> {
    const limit = countOf(count);
    return this.#read(query, true, (entries) => entries.slice(0, limit).map((entry) => this.#value(entry)));
  }

  getAllKeys(query?: KeyQuery, count?: number): Request<KeyOutput[]> {
    const limit = countOf(count);
    return this.#read(query, true, (entries) => entries.slice(0, limit).map((entry) => fromKey(entry.primary)));
  }

  count(query?: KeyQuery): Request<number> {
    return this.#read(query, true, (entries) => entries.length);
  }

  openCursor(query?: KeyQuery, direction?: Direction): Request<CursorWithValue | null> {
    this.data();
    const range = rangeOf(query, true);
    const order = directionOf(direction);
    return openCursor<CursorWithValue>(this, this.#tx, (request) => new CursorWithValue(this, this.#tx, request, range, order));
  }

  openKeyCursor(query?: KeyQuery, direction?: Direction): Request<Cursor | null> {
    this.data();
    const range = rangeOf(query, true);
    const order = directionOf(direction);
    return openCursor<Cursor>(this, this.#tx, (request) => new Cursor(this, this.#tx, request, range, order));
  }
}

type Item = { key: Key; primary: Key; value?: Clone };
type Positioned = { key: Key; primary?: Key };
type Items = { list: readonly Positioned[]; item(at: number): Item };

function itemsOf(source: Store | Index): Items {
  if (source instanceof Store) {
    const records = source.data().records;
    return { list: records, item: (at) => ({ key: records[at].key, primary: records[at].key, value: records[at].value }) };
  }
  const entries = source.data().entries;
  const store = source.objectStore.data();
  return { list: entries, item: (at) => ({ key: entries[at].key, primary: entries[at].primary, value: findRecord(store, entries[at].primary).entry?.value }) };
}

const primaryOf = (item: Positioned) => item.primary ?? item.key;

const position = (item: Positioned, key: Key, primary: Key | undefined) =>
  compare(item.key, key) || (primary === undefined ? 0 : compare(primaryOf(item), primary));

function openCursor<C extends Cursor>(source: Store | Index, tx: Transaction, make: (request: Request<C | null>) => C): Request<C | null> {
  tx.check(false);
  const request = new Request<C | null>(source, tx);
  const cursor = make(request);
  return tx.request(source, () => cursor.move(undefined, undefined, 1), request);
}

type CursorState = { key?: Key; primary?: Key; value?: Clone; gotValue: boolean };
type CursorTarget = { store: Store; primary: Key };

const cursors = new WeakMap<Cursor, CursorState>();

export class Cursor {
  readonly source: Store | Index;
  readonly direction: Direction;
  readonly request: Request<Cursor | null>;
  readonly #tx: Transaction;
  readonly #range: Bounds;

  constructor(source: Store | Index, tx: Transaction, request: Request<Cursor | null>, range: Bounds, direction: Direction) {
    this.source = source;
    this.direction = direction;
    this.request = request;
    this.#tx = tx;
    this.#range = range;
    cursors.set(this, { gotValue: false });
  }

  get #state(): CursorState {
    const state = cursors.get(this);
    if (!state) throw new TypeError("Not a cursor");
    return state;
  }

  get key(): KeyOutput | undefined {
    const key = this.#state.key;
    return key === undefined ? undefined : fromKey(key);
  }

  get primaryKey(): KeyOutput | undefined {
    const primary = this.#state.primary;
    return primary === undefined ? undefined : fromKey(primary);
  }

  protected get storedValue(): Clone | undefined {
    return this.#state.value;
  }

  move(target: Key | undefined, targetPrimary: Key | undefined, count: number): this | null {
    const state = this.#state;
    const { list, item } = itemsOf(this.source);
    const forward = this.direction === "next" || this.direction === "nextunique";
    const unique = this.direction.endsWith("unique");
    let key = state.key;
    let primary = state.primary;
    let at = -1;
    for (let step = 0; step < count; step++) {
      if (forward) {
        at = firstNotBefore(list, (entry) => {
          if (!aboveLower(this.#range, entry.key)) return true;
          if (key !== undefined && (unique ? compare(entry.key, key) <= 0 : position(entry, key, primary) <= 0)) return true;
          if (step === 0 && target !== undefined && position(entry, target, targetPrimary) < 0) return true;
          return false;
        });
        if (at >= list.length) at = -1;
      } else {
        at = firstNotBefore(list, (entry) => {
          if (belowUpper(this.#range, entry.key)) {
            if (key !== undefined && (unique ? compare(entry.key, key) >= 0 : position(entry, key, primary) >= 0)) return false;
            if (step === 0 && target !== undefined && position(entry, target, targetPrimary) > 0) return false;
            return true;
          }
          return false;
        }) - 1;
        if (at >= 0 && unique) at = firstNotBefore(list, (entry) => compare(entry.key, list[at].key) < 0);
      }
      if (at < 0) break;
      const found = item(at);
      key = found.key;
      primary = found.primary;
    }
    if (at < 0 || !inRange(this.#range, list[at].key)) {
      cursors.set(this, { gotValue: false });
      return null;
    }
    const found = item(at);
    cursors.set(this, { key: found.key, primary: found.primary, value: found.value, gotValue: true });
    return this;
  }

  #advanceCheck(): void {
    this.source.data();
    this.#tx.check(false);
    if (!this.#state.gotValue) throw domError("InvalidStateError", "The cursor is moving or past its range.");
  }

  #again(target: Key | undefined, targetPrimary: Key | undefined, count: number): void {
    this.#state.gotValue = false;
    this.request.reopen();
    this.#tx.request(this.source, () => this.move(target, targetPrimary, count), this.request);
  }

  continue(key?: KeyInput): void {
    this.#advanceCheck();
    let target: Key | undefined;
    if (key !== undefined) {
      target = requireKey(key);
      const current = this.#state.key;
      const forward = this.direction === "next" || this.direction === "nextunique";
      if (current !== undefined && (forward ? compare(target, current) <= 0 : compare(target, current) >= 0)) throw domError("DataError", "The key is not past the cursor's.");
    }
    this.#again(target, undefined, 1);
  }

  continuePrimaryKey(key: KeyInput, primaryKey: KeyInput): void {
    this.#advanceCheck();
    if (this.source instanceof Store || this.direction.endsWith("unique")) throw domError("InvalidAccessError", "continuePrimaryKey needs an index cursor that is not unique.");
    this.#again(requireKey(key), requireKey(primaryKey), 1);
  }

  advance(count: number): void {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 2 ** 32 - 1) throw new TypeError("advance takes a count of 1 or more");
    this.#advanceCheck();
    this.#again(undefined, undefined, n);
  }

  #writeCheck(): CursorTarget {
    const store = this.source instanceof Store ? this.source : this.source.objectStore;
    store.data();
    this.#tx.check(true);
    const state = this.#state;
    if (!state.gotValue || state.primary === undefined || !(this instanceof CursorWithValue)) throw domError("InvalidStateError", "The cursor has no record to change.");
    return { store, primary: state.primary };
  }

  delete(): Request<undefined> {
    const { store, primary } = this.#writeCheck();
    const range: Bounds = { lower: primary, upper: primary, lowerOpen: false, upperOpen: false };
    return this.#tx.request(this, () => store.removeRange(range));
  }

  update(value: Cloneable): Request<KeyOutput> {
    const { store, primary } = this.#writeCheck();
    return store.updateAt(primary, value, this);
  }
}

export class CursorWithValue extends Cursor {
  get value(): Cloneable {
    const stored = this.storedValue;
    return stored === undefined ? undefined : revive(stored);
  }
}
