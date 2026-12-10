import { describe, expect, test } from "bun:test";
import { interruptedTurnToolParts, markRecordedInterruptedTurn } from "@/sync/interrupted-turn-recovery";
const NOW = 1700000000000;
const assistant = (id, completed, extra = {}) => ({
  id,
  sessionID: "s",
  role: "assistant",
  time: completed === undefined ? { created: 1 } : { created: 1, completed },
  agent: "build",
  providerID: "p",
  modelID: "m",
  ...extra
});
const user = (id, extra = {}) => ({ id, sessionID: "s", role: "user", time: { created: 1 }, ...extra });
const idleMessage = (id, outcome, error) => {
  const message = { id, sessionID: "s", role: "idle", time: { created: 2 }, outcome };
  if (error)
    message.error = error;
  return message;
};
const tool = (id, state) => ({ id, type: "tool", tool: "bash", callID: id, state });
const text = (id) => ({ id, type: "text", text: "hi" });
const stateOf = (patch) => ({
  message: {},
  part: {},
  session_status: {},
  permission: {},
  form: {},
  ...patch
});

describe("interruptedTurnToolParts", () => {
  test("no messages", () => {
    expect(interruptedTurnToolParts(stateOf({}), "s", NOW));
  });
  test("pending form blocks", () => {
    expect(interruptedTurnToolParts(stateOf({ form: { s: [{ id: "f" }] }, message: { s: [assistant("a")] } }), "s", NOW));
  });
  test("pending permission blocks", () => {
    expect(interruptedTurnToolParts(stateOf({ permission: { s: [{ id: "p" }] }, message: { s: [assistant("a")] } }), "s", NOW));
  });
  test("busy status blocks", () => {
    expect(interruptedTurnToolParts(stateOf({ session_status: { s: { type: "busy" } }, message: { s: [assistant("a")] } }), "s", NOW));
  });
  test("idle status passes", () => {
    expect(interruptedTurnToolParts(stateOf({ session_status: { s: { type: "idle" } }, message: { s: [assistant("a")] } }), "s", NOW));
  });
  test("last real message is from the user", () => {
    expect(interruptedTurnToolParts(stateOf({ message: { s: [assistant("a"), user("u")] } }), "s", NOW));
  });
  test("pending inbox user message is skipped", () => {
    expect(interruptedTurnToolParts(stateOf({ message: { s: [assistant("a"), user("u", { pending: true })] } }), "s", NOW));
  });
  test("idle marker after assistant is skipped", () => {
    expect(interruptedTurnToolParts(stateOf({ message: { s: [assistant("a"), idleMessage("i", "interrupted")] } }), "s", NOW));
  });
  test("unfinished assistant without parts closes with aborted", () => {
    expect(interruptedTurnToolParts(stateOf({ message: { s: [user("u"), assistant("a")] } }), "s", NOW));
  });
  test("unfinished assistant with given failure", () => {
    const failure = { type: "provider", message: "rate limited" };
    expect(interruptedTurnToolParts(stateOf({ message: { s: [assistant("a")] } }), "s", NOW, failure));
  });
  test("unfinished assistant with tool parts", () => {
    expect(interruptedTurnToolParts(stateOf({
      message: { s: [assistant("a")] },
      part: { a: [
        text("t1"),
        tool("pending", { status: "pending", input: {} }),
        tool("running", { status: "running", input: {}, time: { start: 500 } }),
        tool("done", { status: "completed", input: {}, output: "ok", time: { start: 1, end: 2 } }),
        tool("failed", { status: "error", input: {}, error: "boom", time: { start: 1, end: 2 } })
      ] }
    }), "s", NOW));
  });
  test("completed assistant without recorded interruption", () => {
    expect(interruptedTurnToolParts(stateOf({
      message: { s: [assistant("a", 99)] },
      part: { a: [tool("running", { status: "running", input: {}, time: { start: 5 } })] }
    }), "s", NOW));
  });
  test("completed assistant with recorded interruption and nothing to fix", () => {
    expect(interruptedTurnToolParts(stateOf({
      message: { s: [assistant("a", 99)] },
      part: { a: [text("t"), tool("done", { status: "completed", input: {}, time: { start: 1, end: 2 } })] }
    }), "s", NOW, undefined, true));
  });
  test("completed assistant with recorded interruption tags interrupted tools", () => {
    const result = interruptedTurnToolParts(stateOf({
      message: { s: [assistant("a", 99)] },
      part: { a: [
        tool("int", { status: "error", input: {}, error: "Interrupted", time: { start: 1, end: 2 } }),
        tool("tagged", { status: "error", input: {}, error: "Interrupted", errorSource: "remote", time: { start: 1, end: 2 } }),
        tool("typed", { status: "error", input: {}, error: "Interrupted", errorType: "x", time: { start: 1, end: 2 } }),
        tool("other", { status: "error", input: {}, error: "Other", time: { start: 1, end: 2 } }),
        tool("run", { status: "running", input: {}, time: { start: 3 } })
      ] }
    }), "s", NOW, undefined, true);
    expect(result);
  });
  test("completed messages array is reused", () => {
    const messages = [assistant("a", 99)];
    const result = interruptedTurnToolParts(stateOf({
      message: { s: messages },
      part: { a: [tool("int", { status: "error", input: {}, error: "Interrupted", time: { start: 1, end: 2 } })] }
    }), "s", NOW, undefined, true);
    expect(result?.messages === messages);
  });
  test("unfinished messages array is copied", () => {
    const messages = [assistant("a")];
    const result = interruptedTurnToolParts(stateOf({ message: { s: messages } }), "s", NOW);
    expect([result?.messages === messages, messages]);
  });
  test("other session's messages are untouched", () => {
    expect(interruptedTurnToolParts(stateOf({ message: { other: [assistant("a")] } }), "s", NOW));
  });
});

describe("markRecordedInterruptedTurn", () => {
  const makeStore = (patch) => {
    let state = stateOf(patch);
    let writes = 0;
    const store = {
      getState: () => state,
      setState: (update) => {
        writes += 1;
        state = { ...state, ...update(state) };
      }
    };
    return { store, get: () => state, writes: () => writes };
  };
  test("no idle marker", () => {
    const s = makeStore({ message: { s: [assistant("a", 9)] } });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
  test("succeeded outcome", () => {
    const s = makeStore({ message: { s: [assistant("a", 9), idleMessage("i", "succeeded")] } });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
  test("user message after the marker", () => {
    const s = makeStore({ message: { s: [assistant("a", 9), idleMessage("i", "interrupted"), user("u")] } });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
  test("marker with no assistant before it", () => {
    const s = makeStore({ message: { s: [idleMessage("i", "interrupted")] } });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
  test("interrupted, completed, nothing to fix", () => {
    const s = makeStore({
      message: { s: [assistant("a", 9), idleMessage("i", "interrupted")] },
      part: { a: [text("t")] }
    });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
  test("interrupted, completed, tags interrupted tool", () => {
    const s = makeStore({
      message: { s: [assistant("a", 9), idleMessage("i", "interrupted")], other: [user("x")] },
      part: { a: [tool("int", { status: "error", input: {}, error: "Interrupted", time: { start: 1, end: 2 } })], z: [text("z")] }
    });
    markRecordedInterruptedTurn(s.store, "s");
    expect([s.writes(), s.get().message, s.get().part]);
  });
  test("failed, completed, tags interrupted tool", () => {
    const s = makeStore({
      message: { s: [assistant("a", 9), idleMessage("i", "failed", { type: "provider", message: "500" })] },
      part: { a: [tool("int", { status: "error", input: {}, error: "Interrupted", time: { start: 1, end: 2 } })] }
    });
    markRecordedInterruptedTurn(s.store, "s");
    expect([s.writes(), s.get().part]);
  });
  test("latest idle marker wins", () => {
    const s = makeStore({
      message: { s: [assistant("a", 9), idleMessage("i1", "interrupted"), idleMessage("i2", "succeeded")] },
      part: { a: [tool("int", { status: "error", input: {}, error: "Interrupted", time: { start: 1, end: 2 } })] }
    });
    markRecordedInterruptedTurn(s.store, "s");
    expect(s.writes());
  });
});
