import { describe, expect, test } from "bun:test";
import {
  readDirectoryFormSnapshot,
  readDirectoryPermissionSnapshot,
  readDirectoryStatusSnapshot,
  recordDirectoryRecoveryEvent,
  selectHeldSessionStatuses,
  watchDirectoryPermissionReplies
} from "@/sync/directory-recovery-snapshots";
const makeSource = (initial = {}) => {
  let state = { session_status: {}, permission: {}, form: {}, ...initial };
  const source = { getState: () => state };
  const patch = (next) => {
    state = { ...state, ...next };
  };
  return { source, patch };
};
const ev = (event) => event;
const perm = (id, sessionID, extra = {}) => ({ id, sessionID, permission: "edit", ...extra });
const form = (id, sessionID, extra = {}) => ({ id, sessionID, ...extra });
const busy = { type: "busy" };
const idle = { type: "idle" };

describe("recordDirectoryRecoveryEvent", () => {
  test("no observers", () => {
    const { source } = makeSource();
    expect(recordDirectoryRecoveryEvent(source, ev({ type: "session.deleted", properties: { sessionID: "s" } })));
  });
});

describe("watchDirectoryPermissionReplies", () => {
  test("replied, asked again, stopped", () => {
    const { source } = makeSource();
    const watch = watchDirectoryPermissionReplies(source);
    const p1 = perm("p1", "s1");
    expect(watch.has(p1));
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.replied", properties: { sessionID: "s1", requestID: "p1" } }));
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.replied", properties: { sessionID: "s1", requestID: "p2" } }));
    expect([watch.has(p1), watch.has(perm("p2", "s1")), watch.has(perm("p1", "s2"))]);
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.asked", properties: perm("p1", "s1") }));
    expect([watch.has(p1), watch.has(perm("p2", "s1"))]);
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.asked", properties: perm("p9", "unknown") }));
    watch.stop();
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.replied", properties: { sessionID: "s1", requestID: "p1" } }));
    expect(watch.has(p1));
  });
  test("other events are ignored", () => {
    const { source } = makeSource();
    const watch = watchDirectoryPermissionReplies(source);
    recordDirectoryRecoveryEvent(source, ev({ type: "session.deleted", properties: { sessionID: "s1" } }));
    expect(watch.has(perm("p1", "s1")));
    watch.stop();
  });
});

describe("selectHeldSessionStatuses", () => {
  test("keeps only held sessions", () => {
    const statuses = { a: busy, b: idle, c: busy };
    const sessions = [{ id: "a" }, { id: "c" }, { id: "z" }];
    expect(selectHeldSessionStatuses(statuses, sessions));
  });
  test("no sessions", () => {
    expect(selectHeldSessionStatuses({ a: busy }, []));
  });
  test("no statuses", () => {
    expect(selectHeldSessionStatuses({}, [{ id: "a" }]));
  });
});

describe("readDirectoryStatusSnapshot", () => {
  test("plain fetch", async () => {
    const { source } = makeSource();
    expect(await readDirectoryStatusSnapshot(source, async () => ({ a: busy })));
  });
  test("events during the read win over the fetch", async () => {
    const { source } = makeSource();
    const snapshot = await readDirectoryStatusSnapshot(source, async () => {
      recordDirectoryRecoveryEvent(source, ev({ type: "session.status", properties: { sessionID: "a", status: { type: "retry", attempt: 1, message: "x", next: 5 } } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.idle", properties: { sessionID: "b" } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.error", properties: { sessionID: "c" } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.error", properties: {} }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.deleted", properties: { sessionID: "d" } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.patched", properties: { sessionID: "e", patch: { time: { archived: 5 } } } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.patched", properties: { sessionID: "f", patch: { title: "t" } } }));
      return { a: busy, b: busy, c: busy, d: busy, e: busy, f: busy };
    });
    expect(snapshot);
  });
  test("store changes during the read win over the fetch", async () => {
    const { source, patch } = makeSource({ session_status: { kept: busy, dropped: busy } });
    const snapshot = await readDirectoryStatusSnapshot(source, async () => {
      patch({ session_status: { kept: source.getState().session_status.kept, added: idle } });
      return { kept: idle, dropped: busy, fetched: busy };
    });
    expect(snapshot);
  });
  test("observer is removed after the read", async () => {
    const { source } = makeSource();
    await readDirectoryStatusSnapshot(source, async () => ({}));
    const watch = watchDirectoryPermissionReplies(source);
    recordDirectoryRecoveryEvent(source, ev({ type: "permission.replied", properties: { sessionID: "s", requestID: "r" } }));
    expect(watch.has(perm("r", "s")));
    watch.stop();
  });
  test("failing read rejects", async () => {
    const { source } = makeSource();
    expect(await readDirectoryStatusSnapshot(source, async () => {
      throw new Error("offline");
    }).catch((error) => error.message));
  });
});

describe("readDirectoryPermissionSnapshot", () => {
  test("groups and sorts by session", async () => {
    const { source } = makeSource();
    expect(await readDirectoryPermissionSnapshot(source, async () => [
      perm("p3", "s1"),
      perm("p1", "s1"),
      perm("p2", "s2"),
      perm("", "s2"),
      perm("p4", "")
    ]));
  });
  test("events and store changes during the read", async () => {
    const kept = perm("k", "s1");
    const gone = perm("g", "s1");
    const { source, patch } = makeSource({ permission: { s1: [kept, gone] } });
    const snapshot = await readDirectoryPermissionSnapshot(source, async () => {
      const replaced = perm("k", "s1", { permission: "bash" });
      patch({ permission: { s1: [replaced], s3: [perm("n", "s3")] } });
      recordDirectoryRecoveryEvent(source, ev({ type: "permission.asked", properties: perm("a", "s2") }));
      recordDirectoryRecoveryEvent(source, ev({ type: "permission.replied", properties: { sessionID: "s1", requestID: "f1" } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.deleted", properties: { sessionID: "s4" } }));
      return [gone, perm("f1", "s1"), perm("f2", "s1"), perm("x", "s4")];
    });
    expect(snapshot);
  });
  test("empty", async () => {
    const { source } = makeSource();
    expect(await readDirectoryPermissionSnapshot(source, async () => []));
  });
});

describe("readDirectoryFormSnapshot", () => {
  test("created and settled during the read", async () => {
    const { source } = makeSource({ form: { s1: [form("f0", "s1")] } });
    const snapshot = await readDirectoryFormSnapshot(source, async () => {
      recordDirectoryRecoveryEvent(source, ev({ type: "form.created", properties: { form: form("f9", "s2") } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "form.settled", properties: { sessionID: "s1", formID: "f1" } }));
      recordDirectoryRecoveryEvent(source, ev({ type: "permission.asked", properties: perm("p", "s1") }));
      recordDirectoryRecoveryEvent(source, ev({ type: "session.patched", properties: { sessionID: "s3", patch: { time: { archived: 1 } } } }));
      return [form("f1", "s1"), form("f2", "s1"), form("f3", "s3")];
    });
    expect(snapshot);
  });
  test("plain fetch", async () => {
    const { source } = makeSource();
    expect(await readDirectoryFormSnapshot(source, async () => [form("b", "s"), form("a", "s")]));
  });
});
