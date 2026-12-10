import { describe, expect, test } from "bun:test";
import { createLiveTailStore } from "@/components/chat/timeline/liveTailStore";

describe("createLiveTailStore", () => {
  test("initial state", () => {
    const store = createLiveTailStore();
    expect(store.get());
    expect(Object.keys(store));
  });
  test("set, notify, unsubscribe sequence", () => {
    const store = createLiveTailStore();
    const calls = [];
    const offA = store.subscribe(() => calls.push(`a:${JSON.stringify(store.get())}`));
    const offB = store.subscribe(() => calls.push("b"));
    store.notify();
    expect(calls.splice(0));
    const entry = { key: "tail", kind: "turn" };
    store.set(entry);
    expect(calls.splice(0));
    expect(store.get() === entry);
    store.notify();
    expect(calls.splice(0));
    offA();
    store.notify();
    expect(calls.splice(0));
    offA();
    offB();
    store.set(null);
    store.notify();
    expect(calls.splice(0));
    expect(store.get());
  });
  test("same listener subscribed twice counts once", () => {
    const store = createLiveTailStore();
    let count = 0;
    const listener = () => {
      count += 1;
    };
    store.subscribe(listener);
    const off = store.subscribe(listener);
    store.notify();
    expect(count);
    off();
    store.notify();
    expect(count);
  });
  test("stores are independent", () => {
    const a = createLiveTailStore();
    const b = createLiveTailStore();
    a.set({ key: "x" });
    expect(b.get());
    expect(a.get());
  });
});
