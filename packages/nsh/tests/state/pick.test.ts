import { effect } from "nsh";
import { expect, test } from "nsh/test";
import { createStore } from "zustand/vanilla";

import { pick, type ReadableStore } from "../../src/state/bind";

type State = { a: number; b: number; list: string[]; sum(): number; add(): void };

const make = () => createStore<State>()((set, get) => ({
  a: 1,
  b: 1,
  list: [],
  sum: () => get().a + get().b,
  add: () => set({ a: get().a + 1 }),
}));

function raise(): never {
  throw new Error("no item");
}

function seen<T, U>(store: ReadableStore<T>, selector: (state: T) => U): U[] {
  const values: U[] = [];
  effect(() => { values.push(pick(store, selector)); });
  return values;
}

test("a selector runs again only when a field it read changed", () => {
  const store = make();
  const a = seen(store, (state) => state.a);
  const either = seen(store, (state) => (state.a > 1 ? state.b : 0));
  const action = seen(store, (state) => state.add);
  store.setState({ b: 2 });
  expect(a).toEqual([1]);
  expect(either).toEqual([0]);
  store.setState({ a: 2, b: 3 });
  expect(a).toEqual([1, 2]);
  expect(either).toEqual([0, 3]);
  store.setState({ b: 4 });
  expect(either).toEqual([0, 3, 4]);
  expect(action.length).toBe(1);
});

test("a selector whose fields cannot be known follows every change", () => {
  const store = make();
  const called = seen(store, (state) => state.sum());
  const listed = seen(store, (state) => Object.keys(state).length);
  const outside = seen(store, () => store.getState().b);
  const state = seen(store, (current) => current);
  store.setState({ b: 5 });
  expect(called).toEqual([2, 6]);
  expect(listed.length).toBe(2);
  expect(outside).toEqual([1, 5]);
  expect(state).toHaveLength(2);
  expect(Object.is(state[1], store.getState())).toBe(true);
});

test("a selector that threw runs again on the next change", () => {
  const store = createStore<{ item?: { id: string }; tone: string }>()(() => ({ tone: "x" }));
  const values: string[] = [];
  effect(() => {
    try { values.push(pick(store, (state) => (state.item?.id ?? raise()) + state.tone)); } catch { values.push("none"); }
  });
  store.setState({ item: { id: "a" } });
  store.setState({ tone: "y" });
  expect(values).toEqual(["none", "ax", "ay"]);
});

test("a state replaced by none is followed like a field that changed", () => {
  let state: { id: string } | null = { id: "a" };
  const listeners = new Set<() => void>();
  const store: ReadableStore<{ id: string } | null> = {
    getState: () => state,
    subscribe(listener) {
      const run = () => listener(state, null);
      listeners.add(run);
      return () => listeners.delete(run);
    },
  };
  const ids = seen(store, (current) => current?.id ?? "none");
  for (const next of [null, { id: "b" }]) {
    state = next;
    for (const run of listeners) run();
  }
  expect(ids).toEqual(["a", "none", "b"]);
});
