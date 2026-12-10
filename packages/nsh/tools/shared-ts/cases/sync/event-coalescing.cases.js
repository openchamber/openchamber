import { describe, expect, test } from "bun:test";
import { coalesceKey, mergeCoalesced } from "@/sync/event-coalescing";
const ev = (event) => event;

describe("coalesceKey", () => {
  test("session.status", () => {
    expect(coalesceKey(ev({ type: "session.status", properties: { sessionID: "s1", status: { type: "busy" } } })));
  });
  test("session.patched", () => {
    expect(coalesceKey(ev({ type: "session.patched", properties: { sessionID: "s1", patch: {} } })));
  });
  test("message.patched", () => {
    expect(coalesceKey(ev({ type: "message.patched", properties: { sessionID: "s1", messageID: "m1", patch: {} } })));
  });
  test("message.part.delta", () => {
    expect(coalesceKey(ev({ type: "message.part.delta", properties: { sessionID: "s", messageID: "m1", partID: "p1", field: "text", delta: "a" } })));
  });
  test("vcs.branch.updated", () => {
    expect(coalesceKey(ev({ type: "vcs.branch.updated", properties: { branch: "main" } })));
  });
  test("uncoalesced event", () => {
    expect(coalesceKey(ev({ type: "session.deleted", properties: { sessionID: "s1" } })));
  });
  test("ids with separators and unicode", () => {
    expect(coalesceKey(ev({ type: "message.patched", properties: { sessionID: "a:b", messageID: "м\uD83D\uDE42", patch: {} } })));
  });
});

describe("mergeCoalesced session.status", () => {
  const status = (type, turnStart) => {
    const properties = { sessionID: "s", status: { type } };
    if (turnStart)
      properties.turnStart = turnStart;
    return ev({ type: "session.status", properties });
  };
  test("keeps previous turn start while busy", () => {
    expect(mergeCoalesced(status("busy", { at: 10, source: "live" }), status("busy")));
  });
  test("next turn start wins", () => {
    expect(mergeCoalesced(status("busy", { at: 10, source: "live" }), status("busy", { at: 20, source: "host" })));
  });
  test("idle drops turn start", () => {
    expect(mergeCoalesced(status("busy", { at: 10, source: "live" }), status("idle")));
  });
  test("no turn start anywhere", () => {
    const next = status("busy");
    const merged = mergeCoalesced(status("busy"), next);
    expect([merged, merged === next]);
  });
});

describe("mergeCoalesced message.part.delta", () => {
  const delta = (text) => ev({ type: "message.part.delta", properties: { sessionID: "s", messageID: "m", partID: "p", field: "text", delta: text } });
  test("concatenates", () => {
    expect(mergeCoalesced(delta("Hello, "), delta("world")));
  });
  test("empty deltas", () => {
    expect(mergeCoalesced(delta(""), delta("")));
  });
  test("unicode surrogate halves", () => {
    expect(mergeCoalesced(delta("\uD83D"), delta("\uDE00")));
  });
});

describe("mergeCoalesced patched", () => {
  test("session patches merge with times", () => {
    expect(mergeCoalesced(ev({ type: "session.patched", properties: { sessionID: "s", patch: { title: "a", time: { updated: 1 } } } }), ev({ type: "session.patched", properties: { sessionID: "s", patch: { share: "x", time: { archived: 2 } } } })));
  });
  test("session patches without times", () => {
    expect(mergeCoalesced(ev({ type: "session.patched", properties: { sessionID: "s", patch: { title: "a" } } }), ev({ type: "session.patched", properties: { sessionID: "s", patch: { title: "b" } } })));
  });
  test("session patch time only on previous", () => {
    expect(mergeCoalesced(ev({ type: "session.patched", properties: { sessionID: "s", patch: { time: { updated: 1 } } } }), ev({ type: "session.patched", properties: { sessionID: "s", patch: { title: "b" } } })));
  });
  test("message patches merge with times", () => {
    expect(mergeCoalesced(ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { tokens: 1, time: { created: 1 } } } }), ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { cost: 2, time: { completed: 3 } } } })));
  });
  test("message patches without times", () => {
    expect(mergeCoalesced(ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { cost: 1 } } }), ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { cost: 2 } } })));
  });
  test("message patch time only on next", () => {
    expect(mergeCoalesced(ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { cost: 1 } } }), ev({ type: "message.patched", properties: { sessionID: "s", messageID: "m", patch: { time: { completed: 3 } } } })));
  });
});

describe("mergeCoalesced other", () => {
  test("mismatched types return next", () => {
    const next = ev({ type: "session.patched", properties: { sessionID: "s", patch: {} } });
    expect(mergeCoalesced(ev({ type: "session.status", properties: { sessionID: "s", status: { type: "busy" } } }), next) === next);
  });
  test("vcs.branch.updated returns next", () => {
    const next = ev({ type: "vcs.branch.updated", properties: { branch: "b" } });
    expect(mergeCoalesced(ev({ type: "vcs.branch.updated", properties: { branch: "a" } }), next));
  });
});
