import { describe, expect, test } from "bun:test";
import { createIndexSelectionStore } from "@/components/model-picker/indexSelectionStore";

describe("createIndexSelectionStore", () => {
  test("initial snapshot", () => {
    expect(createIndexSelectionStore().getSnapshot());
  });
  test("set notifies previous, next and global listeners", () => {
    const store = createIndexSelectionStore();
    const calls = [];
    store.subscribe(() => calls.push(`all:${store.getSnapshot()}`));
    store.subscribeIndex(0, () => calls.push("i0"));
    store.subscribeIndex(2, () => calls.push("i2"));
    store.subscribeIndex(5, () => calls.push("i5"));
    store.set(2);
    expect(store.getSnapshot());
    expect(calls.splice(0));
    store.set(2);
    expect(calls.splice(0));
    store.set(5);
    expect(calls.splice(0));
    store.set(-1);
    expect(calls.splice(0));
  });
  test("unsubscribe stops notifications", () => {
    const store = createIndexSelectionStore();
    const calls = [];
    const offAll = store.subscribe(() => calls.push("all"));
    const offOne = store.subscribeIndex(1, () => calls.push("i1a"));
    store.subscribeIndex(1, () => calls.push("i1b"));
    store.set(1);
    expect(calls.splice(0));
    expect(offAll());
    expect(offAll());
    offOne();
    store.set(0);
    expect(calls.splice(0));
  });
  test("last index listener removed then re-added", () => {
    const store = createIndexSelectionStore();
    const calls = [];
    const off = store.subscribeIndex(3, () => calls.push("first"));
    off();
    off();
    store.subscribeIndex(3, () => calls.push("second"));
    store.set(3);
    expect(calls);
  });
  test("same listener subscribed twice", () => {
    const store = createIndexSelectionStore();
    const calls = [];
    const listener = () => calls.push("x");
    store.subscribe(listener);
    store.subscribe(listener);
    store.set(4);
    expect(calls);
  });
});
