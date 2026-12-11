// Requests and transactions of the host IndexedDB (src/host/indexeddb.ts).
//
// A transaction's requests run in the order they were made, one per task: a request's
// success or error event fires, then the next request runs in a later task, so requests
// made in the event's handler, or in the promise reactions it starts (`await` of a
// request inside a transaction), join the same transaction as in a browser. The
// transaction is active while its creating task, or a request's event, has not handed
// back to the event loop; a request made after that throws TransactionInactiveError.
// Once no request is left and the transaction is inactive, it commits: a read-write or
// version-change transaction's changes are written to disk (backing.ts) before
// `complete` fires. An error event nobody cancels, a throwing handler, `abort()` or a
// failed write roll every change back and fire `abort`.

import { type Backing, nativeCode, type Op, type Scheduled, type StoreData, type Undo } from "./backing";
import { defineHandlers, dispatch, type Handler, IdbEvent, IdbTarget } from "./events";

export const domError = (name: string, message: string) => new DOMException(message, name);

type Mode = "readonly" | "readwrite" | "versionchange";

/** The connection a transaction belongs to (the Database class). */
export type Owner = IdbTarget & {
  readonly name: string;
  readonly backing: Backing;
};

const settled = new WeakMap<Request, { done: boolean; result: unknown; error: DOMException | null }>();

// `any` as lib.dom's IDBRequest has it: packages/ui writes `IDBRequest` bare and reads `result` as its own type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export class Request<T = any> extends IdbTarget {
  declare onsuccess: Handler;
  declare onerror: Handler;
  readonly source: unknown;
  transaction: Transaction | null;

  constructor(source: unknown, transaction: Transaction | null) {
    super();
    this.source = source;
    this.transaction = transaction;
    settled.set(this, { done: false, result: undefined, error: null });
  }

  get readyState(): "pending" | "done" {
    return settled.get(this)?.done ? "done" : "pending";
  }

  get result(): T {
    const state = settled.get(this);
    if (!state?.done) throw domError("InvalidStateError", "The request has not finished.");
    return state.result as T;
  }

  get error(): DOMException | null {
    const state = settled.get(this);
    if (!state?.done) throw domError("InvalidStateError", "The request has not finished.");
    return state.error;
  }
}

defineHandlers(Request, ["success", "error"]);

export function settle(request: Request, result: unknown): void {
  settled.set(request, { done: true, result, error: null });
}

export function fail(request: Request, error: DOMException): void {
  settled.set(request, { done: true, result: undefined, error });
}

export function reopen(request: Request): void {
  settled.set(request, { done: false, result: undefined, error: null });
}

const asDomError = (error: unknown) => (error instanceof DOMException ? error : domError("UnknownError", error instanceof Error ? error.message : String(error)));

type Queued = { request: Request; op: () => unknown };

export class Transaction extends IdbTarget implements Scheduled {
  declare oncomplete: Handler;
  declare onerror: Handler;
  declare onabort: Handler;
  readonly mode: Mode;
  readonly durability = "default";
  readonly scope: ReadonlySet<string>;
  readonly #owner: Owner;
  #state: "pending" | "running" | "committing" | "finished" = "pending";
  #active = true;
  #ticking = false;
  #queue: Queued[] = [];
  #undo: Undo[] = [];
  #redo: Op[] = [];
  #error: DOMException | null = null;
  #stores = new Map<string, unknown>();
  /** Runs once the transaction starts (the open request's upgradeneeded). */
  onStart: (() => void) | null = null;
  /** Hears how the transaction ended, after its last event. */
  onFinish: ((outcome: "complete" | "abort") => void) | null = null;

  constructor(owner: Owner, mode: Mode, scope: ReadonlySet<string>) {
    super();
    this.#owner = owner;
    this.mode = mode;
    this.scope = scope;
    this.#tick();
  }

  get db(): Owner {
    return this.#owner;
  }

  get error(): DOMException | null {
    return this.#error;
  }

  get objectStoreNames(): string[] {
    return listOf(this.mode === "versionchange" ? this.#owner.backing.stores.keys() : this.scope);
  }

  get finished(): boolean {
    return this.#state === "finished";
  }

  get backing(): Backing {
    return this.#owner.backing;
  }

  /** The store `name` as this transaction holds it (`make` builds the object once). */
  storeObject<S>(name: string, make: () => S): S {
    if (this.#state === "finished") throw domError("InvalidStateError", "The transaction has finished.");
    if (this.mode !== "versionchange" && !this.scope.has(name)) throw domError("NotFoundError", `The object store "${name}" is not in this transaction's scope.`);
    if (!this.#owner.backing.stores.has(name)) throw domError("NotFoundError", `There is no object store "${name}".`);
    const known = this.#stores.get(name);
    if (known) return known as S;
    const made = make();
    this.#stores.set(name, made);
    return made;
  }

  forgetStore(name: string): void {
    this.#stores.delete(name);
  }

  /** Throws what a request or change made now would fail with. */
  check(write: boolean): void {
    if (this.#state !== "pending" && this.#state !== "running") throw domError("TransactionInactiveError", "The transaction has finished.");
    if (!this.#active) throw domError("TransactionInactiveError", "The transaction is not active.");
    if (write && this.mode === "readonly") throw domError("ReadOnlyError", "The transaction is read-only.");
  }

  /** Queues a request whose operation runs when its turn comes. */
  request<T>(source: unknown, op: () => T, request: Request<T> = new Request<T>(source, this)): Request<T> {
    this.#queue.push({ request, op });
    if (this.#state === "running") this.#tick();
    return request;
  }

  /** Records one change: how to undo it, and the operation that writes it to disk. */
  record(undo: Undo, op?: Op): void {
    this.#undo.push(undo);
    if (op) this.#redo.push(op);
  }

  store(name: string): StoreData {
    const store = this.#owner.backing.stores.get(name);
    if (!store) throw domError("InvalidStateError", `The object store "${name}" was deleted.`);
    return store;
  }

  start(): void {
    if (this.#state !== "pending") return;
    this.#state = "running";
    if (this.onStart) {
      this.#active = true;
      this.onStart();
    }
    this.#tick();
  }

  /** In a later task: the transaction goes inactive, then runs its next request or commits. */
  #tick(): void {
    if (this.#ticking) return;
    this.#ticking = true;
    setTimeout(() => {
      this.#ticking = false;
      this.#active = false;
      this.#step();
    }, 0);
  }

  #step(): void {
    if (this.#state !== "running") return;
    const next = this.#queue.shift();
    if (!next) {
      void this.#commit();
      return;
    }
    const { request, op } = next;
    let result: unknown;
    try {
      result = op();
    } catch (error) {
      fail(request, asDomError(error));
      this.#active = true;
      const event = new IdbEvent("error", { bubbles: true, cancelable: true });
      const { threw } = dispatch(event, [request, this, this.#owner]);
      if (this.#state === "running" && (threw || !event.defaultPrevented)) this.abortWith(threw ? domError("AbortError", "An error handler threw.") : request.error);
      this.#tick();
      return;
    }
    settle(request, result);
    this.#active = true;
    const { threw } = dispatch(new IdbEvent("success"), [request]);
    if (threw && this.#state === "running") this.abortWith(domError("AbortError", "A success handler threw."));
    this.#tick();
  }

  async #commit(): Promise<void> {
    this.#state = "committing";
    if (this.#redo.length > 0) {
      try {
        await this.#owner.backing.append(this.#redo);
      } catch (error) {
        const code = nativeCode(error);
        const message = error instanceof Error ? error.message : String(error);
        const reason = code === "ERR_IDB_STALE" ? "another window changed the database; try again" : code === "ERR_IDB_UNCERTAIN" ? `its outcome is unknown, the database must be reopened (${message})` : message;
        this.abortWith(domError("UnknownError", `The transaction could not be saved: ${reason}`));
        return;
      }
    }
    this.#state = "finished";
    this.#undo = [];
    this.#redo = [];
    this.#owner.backing.finish(this);
    dispatch(new IdbEvent("complete"), [this]);
    this.onFinish?.("complete");
    if (this.mode !== "readonly") void this.#owner.backing.compact();
  }

  abort(): void {
    if (this.#state === "committing" || this.#state === "finished") throw domError("InvalidStateError", "The transaction has finished.");
    this.abortWith(null);
  }

  /** Rolls every change back now; the error and abort events fire in a later task. */
  abortWith(error: DOMException | null): void {
    if (this.#state === "finished") return;
    for (const undo of this.#undo.reverse()) undo();
    this.#undo = [];
    this.#redo = [];
    this.#error = error;
    this.#state = "finished";
    const pending = this.#queue.splice(0);
    this.#owner.backing.finish(this);
    setTimeout(() => {
      for (const { request } of pending) {
        fail(request, domError("AbortError", "The transaction was aborted."));
        dispatch(new IdbEvent("error", { bubbles: true, cancelable: true }), [request, this, this.#owner]);
      }
      dispatch(new IdbEvent("abort", { bubbles: true }), [this, this.#owner]);
      this.onFinish?.("abort");
    }, 0);
  }

  commit(): void {
    if (this.#state !== "running" && this.#state !== "pending") throw domError("InvalidStateError", "The transaction has finished.");
    this.#active = false;
  }
}

defineHandlers(Transaction, ["complete", "error", "abort"]);

/** A DOMStringList: a sorted array of names with `contains` and `item`. */
export function listOf(names: Iterable<string>): string[] & { contains(name: string): boolean; item(index: number): string | null } {
  const list = [...names].sort() as string[] & { contains(name: string): boolean; item(index: number): string | null };
  Object.defineProperty(list, "contains", { value: (name: string) => list.includes(name) });
  Object.defineProperty(list, "item", { value: (index: number) => list[index] ?? null });
  return list;
}
