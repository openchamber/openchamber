import { describe, expect, test } from "bun:test";
import { projectTurnActivity } from "@/components/chat/lib/turns/projectTurnActivity";
const msg = (id, parts) => ({ info: { id, role: "assistant" }, parts });
const run = (assistantMessages) => projectTurnActivity({ turnId: "t1", assistantMessages });

describe("projectTurnActivity", () => {
  test("no messages", () => {
    expect(run([]));
  });
  test("text only", () => {
    expect(run([msg("a1", [{ id: "p1", type: "text", text: "hi" }])]));
  });
  test("tool with state end", () => {
    expect(run([msg("a1", [{ id: "p1", type: "tool", state: { status: "completed", time: { start: 1, end: 9 } } }])]));
  });
  test("tool without id uses generated id", () => {
    expect(run([msg("a1", [{ type: "text", text: "x" }, { type: "tool", state: { status: "running" } }])]));
  });
  test("reasoning with text and part time", () => {
    expect(run([msg("a1", [{ id: "r1", type: "reasoning", text: "thinking", time: { start: 1, end: 5 } }])]));
  });
  test("reasoning with content fallback", () => {
    expect(run([msg("a1", [{ id: "r1", type: "reasoning", text: "", content: "from content" }])]));
  });
  test("reasoning invisible text is skipped", () => {
    expect(run([msg("a1", [{ id: "r1", type: "reasoning", text: ` 
	​⁠️` }])]));
  });
  test("reasoning invisible text, visible content", () => {
    expect(run([msg("a1", [{ id: "r1", type: "reasoning", text: "​", content: "ok" }])]));
  });
  test("reasoning with non-string text", () => {
    expect(run([msg("a1", [{ id: "r1", type: "reasoning", text: 42, content: null }])]));
  });
  test("non-numeric end times", () => {
    expect(run([msg("a1", [{ id: "p1", type: "tool", state: { time: { end: "9" } }, time: { end: 3 } }, { id: "p2", type: "tool", time: { end: "x" } }])]));
  });
  test("several messages mixed", () => {
    expect(run([
      msg("a1", [{ id: "r1", type: "reasoning", text: "\uD83E\uDD14 hmm" }, { id: "t1", type: "text", text: "a" }]),
      msg("a2", [{ type: "step-start" }, { type: "tool", state: { status: "error", time: { start: 2, end: 3 } } }])
    ]));
  });
});
