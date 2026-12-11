import { type Backing, backingFor, emptyStore, files } from "./backing";
import { isString } from "./clone";
import { dispatch, type Handler, handlerOf, IdbEvent, IdbTarget, setHandler, VersionChangeEvent } from "./events";
import { compare, type KeyInput, type KeyPath, readKeyPath, requireKey } from "./keys";
import type { Store } from "./store";
import { domError, listOf, type NameList, Request, Transaction } from "./transaction";

const later = (work: () => void) => setTimeout(work, 0);

type Connection = { backing: Backing; version: number; closed: boolean; upgrade: Transaction | null };

const connections = new WeakMap<Database, Connection>();

const stateOf = (db: Database): Connection => {
  const state = connections.get(db);
  if (!state) throw new TypeError("Not an IndexedDB connection");
  return state;
};

const isSingleName = (names: string | Iterable<string>): names is string => Object(names) instanceof String;

export type StoreOptions = { keyPath?: KeyPath | null; autoIncrement?: boolean };

export class Database extends IdbTarget {
  readonly name: string;

  constructor(backing: Backing, version: number) {
    super();
    this.name = backing.name;
    connections.set(this, { backing, version, closed: false, upgrade: null });
  }

  get onabort(): Handler {
    return handlerOf(this, "abort");
  }

  set onabort(handler: Handler) {
    setHandler(this, "abort", handler);
  }

  get onclose(): Handler {
    return handlerOf(this, "close");
  }

  set onclose(handler: Handler) {
    setHandler(this, "close", handler);
  }

  get onerror(): Handler {
    return handlerOf(this, "error");
  }

  set onerror(handler: Handler) {
    setHandler(this, "error", handler);
  }

  get onversionchange(): Handler {
    return handlerOf(this, "versionchange");
  }

  set onversionchange(handler: Handler) {
    setHandler(this, "versionchange", handler);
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

  get objectStoreNames(): NameList {
    return listOf(stateOf(this).backing.stores.keys());
  }

  set upgrade(transaction: Transaction | null) {
    stateOf(this).upgrade = transaction;
  }

  transaction(storeNames: string | Iterable<string>, mode: "readonly" | "readwrite" | "versionchange" = "readonly"): Transaction {
    const state = stateOf(this);
    if (state.upgrade && !state.upgrade.finished) throw domError("InvalidStateError", "A version change transaction is running.");
    if (state.closed) throw domError("InvalidStateError", "The connection is closed.");
    const names = new Set(isSingleName(storeNames) ? [storeNames] : [...storeNames].map(String));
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

  createObjectStore(name: string, options: StoreOptions = {}): Store {
    const upgrade = this.#upgrading();
    const backing = stateOf(this).backing;
    const storeName = String(name);
    const keyPath = options.keyPath === undefined || options.keyPath === null ? null : readKeyPath(options.keyPath);
    const autoIncrement = Boolean(options.autoIncrement);
    if (backing.stores.has(storeName)) throw domError("ConstraintError", `The object store "${storeName}" already exists.`);
    if (autoIncrement && keyPath !== null && (keyPath === "" || !isString(keyPath))) throw domError("InvalidAccessError", "A key generator needs a key path that names one property.");
    backing.stores.set(storeName, emptyStore(storeName, keyPath, autoIncrement));
    upgrade.record(() => {
      backing.stores.delete(storeName);
    }, { t: "createStore", name: storeName, keyPath, autoIncrement });
    return upgrade.objectStore(storeName);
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

export class OpenRequest extends Request<Database | undefined> {
  get onblocked(): Handler {
    return handlerOf(this, "blocked");
  }

  set onblocked(handler: Handler) {
    setHandler(this, "blocked", handler);
  }

  get onupgradeneeded(): Handler {
    return handlerOf(this, "upgradeneeded");
  }

  set onupgradeneeded(handler: Handler) {
    setHandler(this, "upgradeneeded", handler);
  }
}

const failOpen = (request: OpenRequest, error: DOMException) => {
  request.fail(error);
  dispatch(new IdbEvent("error", { bubbles: true, cancelable: true }), [request]);
};

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

async function closeOthers(backing: Backing, request: OpenRequest, oldVersion: number, newVersion: number | null): Promise<void> {
  const others = [...backing.connections].filter((connection): connection is Database => connection instanceof Database && !connection.closed);
  for (const other of others) dispatch(new VersionChangeEvent("versionchange", oldVersion, newVersion), [other]);
  const open = others.filter((other) => !other.closed);
  if (open.length === 0) return;
  dispatch(new VersionChangeEvent("blocked", oldVersion, newVersion), [request]);
  await backing.untilClosed(open);
}

async function upgradeTo(backing: Backing, request: OpenRequest, current: number, requested: number): Promise<void> {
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
    request.settle(db);
    const threw = dispatch(new VersionChangeEvent("upgradeneeded", current, requested), [request]);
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
}

async function runOpen(request: OpenRequest, name: string, version: number | undefined): Promise<void> {
  let backing: Backing;
  try {
    backing = await backingFor(name);
  } catch (cause) {
    later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be read: ${messageOf(cause)}`)));
    return;
  }
  await backing.exclusive(async () => {
    await backing.refresh().catch((cause) => console.error(`IndexedDB could not reread "${name}"`, cause));
    const current = backing.version;
    const requested = version ?? Math.max(current, 1);
    if (requested < current) {
      later(() => failOpen(request, domError("VersionError", `The database "${name}" is at version ${current}, above ${requested}.`)));
      return;
    }
    if (requested > current) {
      await upgradeTo(backing, request, current, requested);
      return;
    }
    const db = new Database(backing, current);
    backing.connections.add(db);
    later(() => {
      request.settle(db);
      dispatch(new IdbEvent("success"), [request]);
    });
  });
}

async function runDelete(request: OpenRequest, name: string): Promise<void> {
  let backing: Backing;
  try {
    backing = await backingFor(name);
  } catch (cause) {
    later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be read: ${messageOf(cause)}`)));
    return;
  }
  await backing.exclusive(async () => {
    await backing.refresh().catch((cause) => console.error(`IndexedDB could not reread "${name}"`, cause));
    const old = backing.version;
    await closeOthers(backing, request, old, null);
    try {
      await backing.remove();
    } catch (cause) {
      later(() => failOpen(request, domError("UnknownError", `The database "${name}" could not be deleted: ${messageOf(cause)}`)));
      return;
    }
    later(() => {
      request.settle(undefined);
      dispatch(new VersionChangeEvent("success", old, null), [request]);
    });
  });
}

export type DatabaseInfo = { name: string; version: number };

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

  async databases(): Promise<DatabaseInfo[]> {
    if (!files) return [];
    const names = await files.names();
    const out: DatabaseInfo[] = [];
    for (const name of names) {
      const backing = await backingFor(name).catch(() => null);
      if (backing && backing.version > 0) out.push({ name, version: backing.version });
    }
    return out;
  }

  cmp(first: KeyInput, second: KeyInput): number {
    return compare(requireKey(first), requireKey(second));
  }
}
