import { type Backing, nativeCode, type Op, type Scheduled, type StoreData, type Undo } from "./backing";
import type { Cloneable } from "./clone";
import { dispatch, type Handler, handlerOf, IdbEvent, IdbTarget, setHandler } from "./events";
import { type Cursor, type Index, Store } from "./store";

export const domError = (name: string, message: string) => new DOMException(message, name);

type Mode = "readonly" | "readwrite" | "versionchange";

export type Owner = IdbTarget & {
  readonly name: string;
  readonly backing: Backing;
};

export type RequestSource = Store | Index | Cursor | null;

export class NameList extends Array<string> {
  contains(name: string): boolean {
    return this.includes(name);
  }

  item(index: number): string | null {
    return this[index] ?? null;
  }
}

export function listOf(names: Iterable<string>): NameList {
  const list = new NameList();
  list.push(...[...names].sort());
  return list;
}

export class BaseRequest extends IdbTarget {
  readonly source: RequestSource;
  transaction: Transaction | null;
  #done = false;
  #error: DOMException | null = null;

  constructor(source: RequestSource, transaction: Transaction | null) {
    super();
    this.source = source;
    this.transaction = transaction;
  }

  get onsuccess(): Handler {
    return handlerOf(this, "success");
  }

  set onsuccess(handler: Handler) {
    setHandler(this, "success", handler);
  }

  get onerror(): Handler {
    return handlerOf(this, "error");
  }

  set onerror(handler: Handler) {
    setHandler(this, "error", handler);
  }

  get readyState(): "pending" | "done" {
    return this.#done ? "done" : "pending";
  }

  get error(): DOMException | null {
    if (!this.#done) throw domError("InvalidStateError", "The request has not finished.");
    return this.#error;
  }

  protected get done(): boolean {
    return this.#done;
  }

  protected finishWith(error: DOMException | null): void {
    this.#done = true;
    this.#error = error;
  }

  fail(error: DOMException): void {
    this.forget();
    this.finishWith(error);
  }

  reopen(): void {
    this.forget();
    this.#done = false;
    this.#error = null;
  }

  protected forget(): void {}
}

export class Request<T = Cloneable> extends BaseRequest {
  #result: T | undefined = undefined;

  get result(): T | undefined {
    if (!this.done) throw domError("InvalidStateError", "The request has not finished.");
    return this.#result;
  }

  settle(result: T): void {
    this.#result = result;
    this.finishWith(null);
  }

  protected forget(): void {
    this.#result = undefined;
  }
}

const asDomError = (cause: unknown) => (cause instanceof DOMException ? cause : domError("UnknownError", cause instanceof Error ? cause.message : String(cause)));

type Queued = { request: BaseRequest; run: () => void };

export class Transaction extends IdbTarget implements Scheduled {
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
  #stores = new Map<string, Store>();
  onStart: (() => void) | null = null;
  onFinish: ((outcome: "complete" | "abort") => void) | null = null;

  constructor(owner: Owner, mode: Mode, scope: ReadonlySet<string>) {
    super();
    this.#owner = owner;
    this.mode = mode;
    this.scope = scope;
    this.#tick();
  }

  get oncomplete(): Handler {
    return handlerOf(this, "complete");
  }

  set oncomplete(handler: Handler) {
    setHandler(this, "complete", handler);
  }

  get onerror(): Handler {
    return handlerOf(this, "error");
  }

  set onerror(handler: Handler) {
    setHandler(this, "error", handler);
  }

  get onabort(): Handler {
    return handlerOf(this, "abort");
  }

  set onabort(handler: Handler) {
    setHandler(this, "abort", handler);
  }

  get db(): Owner {
    return this.#owner;
  }

  get error(): DOMException | null {
    return this.#error;
  }

  get objectStoreNames(): NameList {
    return listOf(this.mode === "versionchange" ? this.#owner.backing.stores.keys() : this.scope);
  }

  get finished(): boolean {
    return this.#state === "finished";
  }

  get backing(): Backing {
    return this.#owner.backing;
  }

  objectStore(name: string): Store {
    const storeName = String(name);
    if (this.#state === "finished") throw domError("InvalidStateError", "The transaction has finished.");
    if (this.mode !== "versionchange" && !this.scope.has(storeName)) throw domError("NotFoundError", `The object store "${storeName}" is not in this transaction's scope.`);
    if (!this.#owner.backing.stores.has(storeName)) throw domError("NotFoundError", `There is no object store "${storeName}".`);
    const known = this.#stores.get(storeName);
    if (known) return known;
    const made = new Store(this, storeName);
    this.#stores.set(storeName, made);
    return made;
  }

  forgetStore(name: string): void {
    this.#stores.delete(name);
  }

  check(write: boolean): void {
    if (this.#state !== "pending" && this.#state !== "running") throw domError("TransactionInactiveError", "The transaction has finished.");
    if (!this.#active) throw domError("TransactionInactiveError", "The transaction is not active.");
    if (write && this.mode === "readonly") throw domError("ReadOnlyError", "The transaction is read-only.");
  }

  request<T>(source: RequestSource, op: () => T, request: Request<T> = new Request<T>(source, this)): Request<T> {
    this.#queue.push({ request, run: () => request.settle(op()) });
    if (this.#state === "running") this.#tick();
    return request;
  }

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
    const { request, run } = next;
    try {
      run();
    } catch (cause) {
      const error = asDomError(cause);
      request.fail(error);
      this.#active = true;
      const event = new IdbEvent("error", { bubbles: true, cancelable: true });
      const threw = dispatch(event, [request, this, this.#owner]);
      if (this.#state === "running" && (threw || !event.defaultPrevented)) this.abortWith(threw ? domError("AbortError", "An error handler threw.") : error);
      this.#tick();
      return;
    }
    this.#active = true;
    const threw = dispatch(new IdbEvent("success"), [request]);
    if (threw && this.#state === "running") this.abortWith(domError("AbortError", "A success handler threw."));
    this.#tick();
  }

  async #commit(): Promise<void> {
    this.#state = "committing";
    if (this.#redo.length > 0) {
      try {
        await this.#owner.backing.append(this.#redo);
      } catch (cause) {
        const code = nativeCode(cause);
        const message = cause instanceof Error ? cause.message : String(cause);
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
        request.fail(domError("AbortError", "The transaction was aborted."));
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
