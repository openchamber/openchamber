// Connections and the factory of the host IndexedDB (src/host/indexeddb.ts): open with
// its upgrade, blocked and version change events, deleteDatabase, and a connection's
// transactions and object stores.

import { type Backing, backingFor, emptyStore, files } from "./backing";
import { defineHandlers, dispatch, type Handler, IdbEvent, IdbTarget, VersionChangeEvent } from "./events";
import { compare, type KeyPath, readKeyPath, requireKey } from "./keys";
import { Store } from "./store";
import { domError, fail, listOf, Request, settle, Transaction } from "./transaction";

const later = (work: () => void) => setTimeout(work, 0);

const connections = new WeakMap<Database, { backing: Backing; version: number; closed: boolean; upgrade: Transaction | null }>();

const stateOf = (db: Database) => {
  const state = connections.get(db);
  if (!state) throw new TypeError("Not an IndexedDB connection");
  return state;
};

export class Database extends IdbTarget {
  declare onabort: Handler;
  declare onclose: Handler;
  declare onerror: Handler;
  declare onversionchange: Handler;
  readonly name: string;

  constructor(backing: Backing, version: number) {
    super();
    this.name = backing.name;
    connections.set(this, { backing, version, closed: false, upgrade: null });
  }

  get backing(): Backing {
    return stateOf(this).backing;
  }

  get version(): number {
    return stateOf(this).version;
  }

  get closed(): boolean {
    return stateOf(this).closed;
  }

  get objectStoreNames(): string[] {
    return listOf(stateOf(this).backing.stores.keys());
  }

  /** The version change transaction of this connection's open, while it runs. */
  set upgrade(transaction: Transaction | null) {
    stateOf(this).upgrade = transaction;
  }

  transaction(storeNames: string | Iterable<string>, mode: "readonly" | "readwrite" | "versionchange" = "readonly", _options?: { durability?: string }): Transaction {
    const state = stateOf(this);
    if (state.upgrade && !state.upgrade.finished) throw domError("InvalidStateError", "A version change transaction is running.");
    if (state.closed) throw domError("InvalidStateError", "The connection is closed.");
    const names = new Set(typeof storeNames === "string" ? [storeNames] : [...storeNames].map(String));
    for (const name of names) if (!state.backing.stores.has(name)) throw domError("NotFoundError", `There is no object store "${name}".`);
    if (names.size === 0) throw domError("InvalidAccessError", "A transaction needs at least one object store.");
    if (mode !== "readonly" && mode !== "readwrite") throw new TypeError(`"${String(mode)}" is not a transaction mode`);
    const transaction = new Transaction(this, mode, names);
    state.backing.schedule(transaction);
    return transaction;
  }

  #upgrading(): Transaction {
    const upgrade = stateOf(this).upgrade;
    if (!upgrade || upgrade.finished) throw domError("InvalidStateError", "Object stores change only in a version change transaction.");
    upgrade.check(false);
    return upgrade;
  }

  createObjectStore(name: string, options: { keyPath?: string | string[] | null; autoIncrement?: boolean } = {}): Store {
    const upgrade = this.#upgrading();
    const backing = stateOf(this).backing;
    const storeName = String(name);
    const keyPath: KeyPath | null = options.keyPath === undefined || options.keyPath === null ? null : readKeyPath(options.keyPath);
    const autoIncrement = Boolean(options.autoIncrement);
    if (backing.stores.has(storeName)) throw domError("ConstraintError", `The object store "${storeName}" already exists.`);
    if (autoIncrement && (keyPath === "" || Array.isArray(keyPath))) throw domError("InvalidAccessError", "A key generator needs a key path that names one property.");
    backing.stores.set(storeName, emptyStore(storeName, keyPath, autoIncrement));
    upgrade.record(() => {
      backing.stores.delete(storeName);
    }, { t: "createStore", name: storeName, keyPath, autoIncrement });
    return upgrade.storeObject(storeName, () => new Store(upgrade, storeName));
  }

  deleteObjectStore(name: string): void {
    const upgrade = this.#upgrading();
    const backing = stateOf(this).backing;
    const data = backing.stores.get(name);
    if (!data) throw domError("NotFoundError", `There is no object store "${name}".`);
    backing.stores.delete(name);
    upgrade.forgetStore(name);
    upgrade.record(() => {
      backing.stores.set(name, data);
    }, { t: "deleteStore", name });
  }

  close(): void {
    const state = stateOf(this);
    if (state.closed) return;
    state.closed = true;
    state.backing.closed(this);
  }
}

defineHandlers(Database, ["abort", "close", "error", "versionchange"]);

/** `objectStore` of a transaction, typed for callers. */
Object.defineProperty(Transaction.prototype, "objectStore", {
  configurable: true,
  writable: true,
  value(this: Transaction, name: string): Store {
    return this.storeObject(String(name), () => new Store(this, String(name)));
  },
});

declare module "./transaction" {
  interface Transaction {
    objectStore(name: string): Store;
  }
}

export class OpenRequest extends Request<Database> {
  declare onblocked: Handler;
  declare onupgradeneeded: Handler;
}

defineHandlers(OpenRequest, ["blocked", "upgradeneeded"]);

const failOpen = (request: OpenRequest, error: DOMException) => {
  fail(request, error);
  dispatch(new IdbEvent("error", { bubbles: true, cancelable: true }), [request]);
};

/** Tells the other open connections of the version change, and waits until they close. */
async function closeOthers(backing: Backing, request: OpenRequest, oldVersion: number, newVersion: number | null): Promise<void> {
  const others = [...backing.connections].filter((connection): connection is Database => connection instanceof Database && !connection.closed);
  for (const other of others) dispatch(new VersionChangeEvent("versionchange", oldVersion, newVersion), [other]);
  const open = others.filter((other) => !other.closed);
  if (open.length === 0) return;
  dispatch(new VersionChangeEvent("blocked", oldVersion, newVersion), [request]);
  await backing.untilClosed(open);
}

async function runOpen(request: OpenRequest, name: string, version: number | undefined): Promise<void> {
  let backing: Backing;
  try {
    backing = await backingFor(name);
  } catch (error) {
    later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be read: ${error instanceof Error ? error.message : String(error)}`)));
    return;
  }
  await backing.exclusive(async () => {
    await backing.refresh().catch((error) => console.error(`IndexedDB could not reread "${name}"`, error));
    const current = backing.version;
    const requested = version ?? Math.max(current, 1);
    if (requested < current) {
      later(() => failOpen(request, domError("VersionError", `The database "${name}" is at version ${current}, above ${requested}.`)));
      return;
    }
    if (requested === current) {
      const db = new Database(backing, current);
      backing.connections.add(db);
      later(() => {
        settle(request, db);
        dispatch(new IdbEvent("success"), [request]);
      });
      return;
    }
    await closeOthers(backing, request, current, requested);
    const db = new Database(backing, requested);
    backing.connections.add(db);
    const upgrade = new Transaction(db, "versionchange", new Set());
    db.upgrade = upgrade;
    request.transaction = upgrade;
    const outcome = new Promise<"complete" | "abort">((resolve) => {
      upgrade.onFinish = resolve;
    });
    upgrade.onStart = () => {
      const previous = backing.version;
      backing.version = requested;
      upgrade.record(() => {
        backing.version = previous;
      }, { t: "version", version: requested });
      settle(request, db);
      const { threw } = dispatch(new VersionChangeEvent("upgradeneeded", current, requested), [request]);
      if (threw) upgrade.abortWith(domError("AbortError", "The upgradeneeded handler threw."));
    };
    backing.schedule(upgrade);
    const ended = await outcome;
    db.upgrade = null;
    request.transaction = null;
    if (ended === "abort" || db.closed) {
      db.close();
      later(() => failOpen(request, domError("AbortError", ended === "abort" ? "The version change transaction was aborted." : "The connection was closed during the upgrade.")));
      return;
    }
    later(() => dispatch(new IdbEvent("success"), [request]));
  });
}

async function runDelete(request: OpenRequest, name: string): Promise<void> {
  let backing: Backing;
  try {
    backing = await backingFor(name);
  } catch (error) {
    later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be read: ${error instanceof Error ? error.message : String(error)}`)));
    return;
  }
  await backing.exclusive(async () => {
    await backing.refresh().catch((error) => console.error(`IndexedDB could not reread "${name}"`, error));
    const old = backing.version;
    await closeOthers(backing, request, old, null);
    try {
      await backing.remove();
    } catch (error) {
      later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be deleted: ${error instanceof Error ? error.message : String(error)}`)));
      return;
    }
    later(() => {
      settle(request, undefined);
      dispatch(new VersionChangeEvent("success", old, null), [request]);
    });
  });
}

export class Factory {
  open(name: string, version?: number): OpenRequest {
    if (name === undefined) throw new TypeError("open needs a name");
    let wanted: number | undefined;
    if (version !== undefined) {
      wanted = Number(version);
      if (!Number.isInteger(wanted) || wanted < 1 || wanted > Number.MAX_SAFE_INTEGER) throw new TypeError("The version must be a whole number of 1 or more.");
    }
    const request = new OpenRequest(null, null);
    void runOpen(request, String(name), wanted);
    return request;
  }

  deleteDatabase(name: string): OpenRequest {
    if (name === undefined) throw new TypeError("deleteDatabase needs a name");
    const request = new OpenRequest(null, null);
    void runDelete(request, String(name));
    return request;
  }

  async databases(): Promise<{ name: string; version: number }[]> {
    if (!files) return [];
    const names = await files.names();
    const out: { name: string; version: number }[] = [];
    for (const name of names) {
      const backing = await backingFor(name).catch(() => null);
      if (backing && backing.version > 0) out.push({ name, version: backing.version });
    }
    return out;
  }

  cmp(first: unknown, second: unknown): number {
    return compare(requireKey(first), requireKey(second));
  }
}
