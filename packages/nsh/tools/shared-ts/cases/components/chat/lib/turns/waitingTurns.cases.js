import { describe, expect, test } from "bun:test";
import { liveTurnIndex } from "@/components/chat/lib/turns/waitingTurns";
const turn = (userInfo, assistants = []) => ({
  userMessage: { info: { id: "u", role: "user", ...userInfo }, parts: [] },
  assistantMessages: assistants.map((info) => ({ info, parts: [] }))
});
const done = { role: "assistant", time: { created: 1, completed: 5 }, finish: "stop" };
const open = { role: "assistant", time: { created: 1 } };
const waiting = turn({ pending: true });

describe("liveTurnIndex", () => {
  test("empty", () => {
    expect(liveTurnIndex([]));
  });
  test("single turn", () => {
    expect(liveTurnIndex([turn({}, [done])]));
  });
  test("single waiting turn", () => {
    expect(liveTurnIndex([waiting]));
  });
  test("waiting after a finished turn stays last", () => {
    expect(liveTurnIndex([turn({}, [done]), waiting]));
  });
  test("waiting after a step in flight", () => {
    expect(liveTurnIndex([turn({}, [open]), waiting]));
  });
  test("waiting after completed 0", () => {
    expect(liveTurnIndex([turn({}, [{ role: "assistant", time: { created: 1, completed: 0 } }]), waiting, waiting]));
  });
  test("waiting after tool-calls finish", () => {
    expect(liveTurnIndex([turn({}, [{ ...done, finish: "tool-calls" }]), waiting]));
  });
  test("synthetic pending counts as waiting", () => {
    expect(liveTurnIndex([turn({}, [open]), turn({ role: "synthetic", pending: true })]));
  });
  test("pending not true is not waiting", () => {
    expect(liveTurnIndex([turn({}, [open]), turn({ pending: "yes" })]));
  });
  test("pending turn with assistant is not waiting", () => {
    expect(liveTurnIndex([turn({}, [open]), turn({ pending: true }, [done])]));
  });
  test("first turn is never skipped", () => {
    expect(liveTurnIndex([waiting, waiting]));
  });
  test("previous turn has no assistants", () => {
    expect(liveTurnIndex([turn({}, []), turn({}, []), waiting]));
  });
  test("previous last message not assistant", () => {
    expect(liveTurnIndex([turn({}, [{ role: "user", time: {} }]), waiting]));
  });
});
