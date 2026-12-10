import { computed, effect, signal, untracked, type Accessor, type Signal } from "nsh";

export type ReadableStore<T> = {
  getState(): T;
  subscribe(listener: (state: T, previous: T) => void): () => void;
};

export type Equality<U> = (previous: U, next: U) => boolean;

const versions = new WeakMap<object, Signal<number>>();

function versionOf<T>(store: ReadableStore<T>): Signal<number> {
  let version = versions.get(store);
  if (version) return version;
  const created = signal(0);
  versions.set(store, created);
  store.subscribe(() => created.update((count) => count + 1));
  return created;
}

export function track<T>(store: ReadableStore<T>): T {
  versionOf(store)();
  return store.getState();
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
  return memo(() => selector(track(store)), equals);
}

export function selectIn<T, U>(
  store: Accessor<ReadableStore<T> | null | undefined>,
  selector: (state: T) => U,
  fallback: U,
  equals: Equality<U> = Object.is,
): Accessor<U> {
  return memo(() => {
    const current = store();
    return current ? selector(track(current)) : fallback;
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
