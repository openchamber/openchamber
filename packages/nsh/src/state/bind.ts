import { batch, computed, effect, signal, untracked, type Accessor, type Signal } from "nsh";

export type ReadableStore<T> = {
  getState(): T;
  subscribe(listener: (state: T, previous: T) => void): () => void;
};

export type Equality<U> = (previous: U, next: U) => boolean;

type Followed = { version: Signal<number>; fields: Map<PropertyKey, { version: Signal<number>; changed(): boolean }> };

const followed = new WeakMap<object, Followed>();

const bump = (version: Signal<number>) => version.update((count) => count + 1);

const isRecord = <T>(state: T): state is T & object => {
  if (state === null || state === undefined) return false;
  const prototype: object | null = Object.getPrototypeOf(state);
  return prototype === null || prototype === Object.prototype;
};

function follow<T>(store: ReadableStore<T>): Followed {
  const known = followed.get(store);
  if (known) return known;
  const created: Followed = { version: signal(0), fields: new Map() };
  followed.set(store, created);
  store.subscribe(() => batch(() => {
    bump(created.version);
    for (const field of created.fields.values()) if (field.changed()) bump(field.version);
  }));
  return created;
}

function followField<T, K extends keyof T>(store: ReadableStore<T>, key: K, value: T[K]) {
  const { fields } = follow(store);
  let field = fields.get(key);
  if (!field) {
    let held = value;
    field = {
      version: signal(0),
      changed() {
        const state = store.getState();
        if (!isRecord(state)) return true;
        const next = state[key];
        if (Object.is(held, next)) return false;
        held = next;
        return true;
      },
    };
    fields.set(key, field);
  }
  field.version();
}

export function track<T>(store: ReadableStore<T>): T {
  follow(store).version();
  return store.getState();
}

export function pick<T, U>(store: ReadableStore<T>, selector: (state: T) => U): U {
  const state = store.getState();
  if (!isRecord(state)) return selector(track(store));
  const read = new Map<keyof T, T[keyof T]>();
  let whole = false;
  const watched = new Proxy(state, {
    get(target, name) {
      // SAFETY: a name the state lacks reads as undefined, as it does without the proxy.
      const key = name as keyof T;
      const value = target[key];
      read.set(key, value);
      return value;
    },
    has(target, name) {
      whole = true;
      return Reflect.has(target, name);
    },
    ownKeys(target) {
      whole = true;
      return Reflect.ownKeys(target);
    },
  });
  let result: U;
  try {
    result = selector(watched);
  } catch (error) {
    track(store);
    throw error;
  }
  if (Object.is(result, watched)) return selector(track(store));
  const calls = [...read.values()].some((value) => value instanceof Function && !Object.is(value, result));
  if (whole || calls || read.size === 0) track(store);
  else for (const [key, value] of read) followField(store, key, value);
  return result;
}

export function snapshot<T>(store: ReadableStore<T>): T {
  return store.getState();
}

export function memo<U>(read: () => U, equals: Equality<U> = Object.is): Accessor<U> {
  let held = false;
  let last: U;
  return computed(() => {
    const next = read();
    if (held && equals(last, next)) return last;
    held = true;
    last = next;
    return next;
  });
}

export function select<T, U>(store: ReadableStore<T>, selector: (state: T) => U, equals: Equality<U> = Object.is): Accessor<U> {
  return memo(() => pick(store, selector), equals);
}

export function selectIn<T, U>(
  store: Accessor<ReadableStore<T> | null | undefined>,
  selector: (state: T) => U,
  fallback: U,
  equals: Equality<U> = Object.is,
): Accessor<U> {
  return memo(() => {
    const current = store();
    return current ? pick(current, selector) : fallback;
  }, equals);
}

export type ScopeOwner<K, S> = {
  ensure(key: K): S;
  pin?(key: K): void;
  unpin?(key: K): void;
};

export function scoped<K, S>(key: Accessor<K | null | undefined>, owner: ScopeOwner<K, S>): Accessor<S | null> {
  const current = computed(() => key() ?? null);
  const store = computed(() => {
    const at = current();
    return at === null ? null : untracked(() => owner.ensure(at));
  });
  effect(() => {
    const at = current();
    if (at === null || !owner.pin) return;
    untracked(() => owner.pin?.(at));
    return () => owner.unpin?.(at);
  });
  return store;
}
