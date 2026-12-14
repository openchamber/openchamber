import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import * as m from "@/sync/session-unread";

// sync/session-unread.test.ts spies on module namespace exports, which NSH's
// bundle does not let a test replace (README, "Why some linked tests are left
// out"). These cases run the module as it is, with every request refused, so
// its metadata and view writes fail the same way in both runtimes.

switchRuntimeEndpoint({ apiBaseUrl: "https://unread.test", runtimeKey: "unread-cases" });

let request;
beforeEach(() => { request = spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 503 })); });
afterEach(() => { request.mockRestore(); });

const session = (id, time = {}, extra = {}) => ({ id, title: id, directory: "/repo", time: { created: 1, updated: 1, ...time }, ...extra });
const seed = (sessions) => useGlobalSessionsStore.getState().applySnapshot(sessions, []);
const held = (id) => {
  const s = useGlobalSessionsStore.getState().entityById.get(id);
  return s ? { viewed: s.time.viewed ?? null, mark: s.metadata?.openchamber?.markedUnread ?? null } : null;
};

describe("sync/session-unread", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("predicates", () => {
    const cases = [
      undefined,
      session("plain"),
      session("idle-unseen", { idle: 5 }),
      session("idle-seen", { idle: 5, viewed: 6 }),
      session("idle-older-view", { idle: 5, viewed: 4 }),
      session("marked", {}, { metadata: { openchamber: { markedUnread: { at: 3 } } } }),
      session("bad-mark", {}, { metadata: { openchamber: { markedUnread: { at: "3" } } } }),
      session("child", { idle: 5 }, { parentID: "plain" }),
      session("archived", { idle: 5, archived: 9 }),
      session("failed", { idle: 5 }, { outcome: "failed" }),
      session("failed-seen", { idle: 5, viewed: 5 }, { outcome: "failed" }),
    ];
    expect(cases.map((s) => [s?.id ?? null, m.canSessionBeUnread(s), m.isSessionUnread(s), m.isSessionMarkedUnread(s), m.isSessionUnreadWithError(s)]));
  });

  test("family, known and unread ids read the global list", () => {
    seed([
      session("root", { idle: 5 }),
      session("child", {}, { parentID: "root" }),
      session("grandchild", {}, { parentID: "child" }),
      session("worker", {}, { metadata: { openchamber: { kind: "workflow-agent", parentID: "root" } } }),
      session("other", { idle: 2, viewed: 3 }),
    ]);
    expect([
      m.getSessionFamilyIds("root"),
      m.getSessionFamilyIds("child"),
      m.getSessionFamilyIds("missing"),
      m.getKnownSessionIds().sort(),
      m.getUnreadSessionIds().sort(),
    ]);
  });

  test("marking seen records the view at once and returns the sessions it touched", () => {
    seed([
      session("v1", { idle: 5 }),
      session("v2", { idle: 5, viewed: 7 }),
      session("v3", { idle: 8, viewed: 2 }),
      session("v4", {}, { parentID: "v1" }),
    ]);
    const touched = m.markSessionsUnreadSeen(["v1", "v2", "v3", "v4", "missing"]);
    expect([touched, held("v1"), held("v2"), held("v3"), held("v4")]);
    expect(m.markSessionsUnreadSeen(["v1", "v3"]));
    expect([m.readVisitBaseline("v1"), m.readVisitBaseline("v2"), m.readVisitBaseline("missing")]);
    m.endSessionVisit("v1");
    expect(m.readVisitBaseline("v1"));
  });

  test("a mark the server cannot store is taken back", async () => {
    seed([session("u1"), session("u2", {}, { metadata: { openchamber: { markedUnread: { at: 4 } } } }), session("u3", {}, { parentID: "u1" })]);
    const first = m.markSessionUnread("u1");
    const shownWhileSaving = held("u1").mark !== null;
    expect([await first, shownWhileSaving, held("u1")]);
    expect([await m.markSessionUnread("u2"), held("u2")]);
    expect([await m.markSessionUnread("u3"), await m.markSessionUnread("missing")]);
  });
});
