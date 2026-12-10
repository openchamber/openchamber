import { describe, expect, test } from "bun:test";
import { readOpeningInbox } from "@/sync/session-opening-inbox";
const inboxItem = (id, parts = null) => ({ info: { id, sessionID: "s", role: "user", pending: true, time: { created: 1 } }, parts });
const makeEntry = (generation = 1) => ({
  snapshot: { generation },
  optimistic: new Map,
  inboxSeeded: false,
  openingInbox: undefined
});
const makeStore = (initial = {}) => {
  let state = { message: {}, part: {}, ...initial };
  const patches = [];
  return {
    store: {
      getState: () => state,
      setState: (patch) => {
        patches.push(patch);
        state = { ...state, ...patch };
      }
    },
    patches,
    get: () => state
  };
};
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("readOpeningInbox", () => {
  test("seeds items into the store", async () => {
    const entry = makeEntry();
    const s = makeStore({ message: { s: [{ id: "old", sessionID: "s", role: "assistant", time: { created: 0 } }] } });
    const result = await readOpeningInbox("s", entry, s.store, () => true, async () => [inboxItem("m1", [{ id: "p1", type: "text", text: "hi" }]), inboxItem("m2")]);
    expect([result, entry.inboxSeeded, entry.openingInbox, s.get()]);
  });
  test("empty inbox marks seeded without writing", async () => {
    const entry = makeEntry();
    const s = makeStore();
    expect([await readOpeningInbox("s", entry, s.store, () => true, async () => []), entry.inboxSeeded, s.patches.length]);
  });
  test("null inbox leaves unseeded", async () => {
    const entry = makeEntry();
    const s = makeStore();
    expect([await readOpeningInbox("s", entry, s.store, () => true, async () => null), entry.inboxSeeded, s.patches.length]);
  });
  test("stale read returns null and does not seed", async () => {
    const entry = makeEntry();
    const s = makeStore();
    expect([await readOpeningInbox("s", entry, s.store, () => false, async () => [inboxItem("m1")]), entry.inboxSeeded, s.patches.length]);
  });
  test("same generation shares the read", async () => {
    const entry = makeEntry();
    const s = makeStore();
    let reads = 0;
    const gate = deferred();
    const first = readOpeningInbox("s", entry, s.store, () => true, () => {
      reads += 1;
      return gate.promise;
    });
    const second = readOpeningInbox("s", entry, s.store, () => true, () => {
      reads += 1;
      return gate.promise;
    });
    expect([first === second, reads, entry.openingInbox?.generation]);
    gate.resolve([inboxItem("m1")]);
    expect([await first, reads, entry.openingInbox]);
  });
  test("new generation starts a new read", async () => {
    const entry = makeEntry(1);
    const s = makeStore();
    const gate = deferred();
    const first = readOpeningInbox("s", entry, s.store, () => true, () => gate.promise);
    entry.snapshot.generation = 2;
    const second = readOpeningInbox("s", entry, s.store, () => true, async () => [inboxItem("m2")]);
    expect(first === second);
    expect(await second);
    gate.resolve([inboxItem("m1")]);
    expect([await first, entry.openingInbox]);
  });
  test("removed ids are filtered out", async () => {
    const entry = makeEntry();
    const s = makeStore();
    const gate = deferred();
    const read = readOpeningInbox("s", entry, s.store, () => true, () => gate.promise);
    entry.openingInbox?.removed.add("m1");
    gate.resolve([inboxItem("m1"), inboxItem("m2")]);
    expect([await read, s.get().message]);
  });
  test("items already present are not written again", async () => {
    const entry = makeEntry();
    const existing = { id: "m1", sessionID: "s", role: "user", pending: true, time: { created: 1 } };
    const s = makeStore({ message: { s: [existing] } });
    await readOpeningInbox("s", entry, s.store, () => true, async () => [inboxItem("m1")]);
    expect([entry.inboxSeeded, s.patches.length]);
  });
  test("record without info", async () => {
    const entry = makeEntry();
    const s = makeStore();
    const bad = { info: null, parts: null };
    const result = await readOpeningInbox("s", entry, s.store, () => true, async () => [bad]).catch((error) => `rejected:${error.message}`);
    expect([result === String(result), entry.inboxSeeded]);
  });
  test("failing read rejects and clears", async () => {
    const entry = makeEntry();
    const s = makeStore();
    const result = await readOpeningInbox("s", entry, s.store, () => true, async () => {
      throw new Error("offline");
    }).catch((error) => error.message);
    expect([result, entry.openingInbox, entry.inboxSeeded]);
  });
});
