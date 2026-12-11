// The events of the host IndexedDB (src/host/indexeddb.ts). Requests, transactions and
// connections are targets of their own here rather than NSH's EventTarget, because an
// IndexedDB event travels a path the platform class does not model: a request's error
// goes on to its transaction and then its connection, where any of them may cancel it.

export type Handler = ((event: IdbEvent) => unknown) | null;
type Listener = ((event: IdbEvent) => unknown) | { handleEvent(event: IdbEvent): unknown };

type Flags = { target: IdbTarget | null; current: IdbTarget | null; canceled: boolean; stopped: boolean; stoppedNow: boolean };

const flags = new WeakMap<IdbEvent, Flags>();
const flagsOf = (event: IdbEvent): Flags => {
  const found = flags.get(event);
  if (!found) throw new TypeError("Not an IndexedDB event");
  return found;
};

export class IdbEvent {
  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  readonly timeStamp = performance.now();
  readonly isTrusted = true;

  constructor(type: string, init: { bubbles?: boolean; cancelable?: boolean } = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? false;
    this.cancelable = init.cancelable ?? false;
    flags.set(this, { target: null, current: null, canceled: false, stopped: false, stoppedNow: false });
  }

  get target(): IdbTarget | null {
    return flagsOf(this).target;
  }

  get currentTarget(): IdbTarget | null {
    return flagsOf(this).current;
  }

  get srcElement(): IdbTarget | null {
    return flagsOf(this).target;
  }

  get defaultPrevented(): boolean {
    return flagsOf(this).canceled;
  }

  preventDefault(): void {
    if (this.cancelable) flagsOf(this).canceled = true;
  }

  stopPropagation(): void {
    flagsOf(this).stopped = true;
  }

  stopImmediatePropagation(): void {
    const state = flagsOf(this);
    state.stopped = true;
    state.stoppedNow = true;
  }

  composedPath(): IdbTarget[] {
    const target = flagsOf(this).target;
    return target ? [target] : [];
  }
}

export class VersionChangeEvent extends IdbEvent {
  readonly oldVersion: number;
  readonly newVersion: number | null;

  constructor(type: string, oldVersion: number, newVersion: number | null) {
    super(type);
    this.oldVersion = oldVersion;
    this.newVersion = newVersion;
  }
}

const listeners = new WeakMap<IdbTarget, Map<string, Listener[]>>();
const handlers = new WeakMap<IdbTarget, Map<string, Handler>>();

export class IdbTarget {
  constructor() {
    listeners.set(this, new Map());
    handlers.set(this, new Map());
  }

  addEventListener(type: string, listener: Listener | null): void {
    if (!listener) return;
    const all = listeners.get(this);
    if (!all) return;
    const list = all.get(type) ?? [];
    if (!list.includes(listener)) list.push(listener);
    all.set(type, list);
  }

  removeEventListener(type: string, listener: Listener | null): void {
    const list = listeners.get(this)?.get(type);
    if (!list || !listener) return;
    const at = list.indexOf(listener);
    if (at >= 0) list.splice(at, 1);
  }

  dispatchEvent(event: IdbEvent): boolean {
    dispatch(event, [this]);
    return !event.defaultPrevented;
  }
}

/** Defines `on<type>` handler properties on a target class's prototype. */
export function defineHandlers(target: { prototype: IdbTarget }, types: readonly string[]): void {
  for (const type of types) {
    Object.defineProperty(target.prototype, `on${type}`, {
      configurable: true,
      enumerable: true,
      get(this: IdbTarget) {
        return handlers.get(this)?.get(type) ?? null;
      },
      set(this: IdbTarget, handler: unknown) {
        handlers.get(this)?.set(type, typeof handler === "function" ? (handler as Handler) : null);
      },
    });
  }
}

/**
 * Dispatches `event` along `path` (the target first, then the parents it bubbles to when
 * it bubbles): the `on<type>` handler, then the listeners, of each. A throwing handler is
 * reported and the others still run; `threw` says whether any threw, which aborts the
 * transaction for success and error events.
 */
export function dispatch(event: IdbEvent, path: readonly IdbTarget[]): { threw: boolean } {
  const state = flagsOf(event);
  state.target = path[0] ?? null;
  let threw = false;
  const targets = event.bubbles ? path : path.slice(0, 1);
  for (const target of targets) {
    if (state.stopped) break;
    state.current = target;
    const handler = handlers.get(target)?.get(event.type) ?? null;
    const heard: Listener[] = [...(handler ? [handler] : []), ...(listeners.get(target)?.get(event.type) ?? [])];
    for (const listener of heard) {
      if (state.stoppedNow) break;
      try {
        if (typeof listener === "function") listener.call(target, event);
        else listener.handleEvent(event);
      } catch (error) {
        threw = true;
        console.error("An IndexedDB event handler threw", error);
      }
    }
  }
  state.current = null;
  return { threw };
}
