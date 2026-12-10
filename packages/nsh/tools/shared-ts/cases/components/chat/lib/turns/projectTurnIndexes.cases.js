import { describe, expect, test } from "bun:test";
import { projectTurnIndexes } from "@/components/chat/lib/turns/projectTurnIndexes";
const turn = (turnId, userInfo, assistants, header) => ({
  turnId,
  userMessageId: String(userInfo.id),
  userMessage: { info: { role: "user", ...userInfo }, parts: [] },
  headerMessageId: header ?? String(userInfo.id),
  assistantMessages: assistants.map((info) => ({ info: { role: "assistant", ...info }, parts: [] })),
  assistantMessageIds: assistants.map((info) => String(info.id))
});

describe("projectTurnIndexes", () => {
  test("no turns", () => {
    expect(projectTurnIndexes([]));
  });
  test("one turn without assistants", () => {
    expect(projectTurnIndexes([turn("t1", { id: "u1" }, [])]));
  });
  test("one turn, one assistant", () => {
    expect(projectTurnIndexes([turn("t1", { id: "u1" }, [{ id: "a1", time: { completed: 5 } }])]));
  });
  test("one turn, three assistants", () => {
    expect(projectTurnIndexes([turn("t1", { id: "u1" }, [{ id: "a1" }, { id: "a2" }, { id: "a3", time: { completed: 1 } }], "h1")]));
  });
  test("two turns, last finished", () => {
    expect(projectTurnIndexes([
      turn("t1", { id: "u1" }, [{ id: "a1", time: { completed: 2 } }]),
      turn("t2", { id: "u2" }, [{ id: "a2", time: { completed: 4 } }])
    ]));
  });
  test("live turn before a waiting one", () => {
    expect(projectTurnIndexes([
      turn("t1", { id: "u1" }, [{ id: "a1", time: {} }]),
      turn("t2", { id: "u2", pending: true }, [])
    ]));
  });
});
