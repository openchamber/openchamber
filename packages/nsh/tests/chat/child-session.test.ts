import { expect, test } from "nsh/test";

import type { Session, ToolPart, ToolState } from "@/lib/opencode/model";
import { linkedChildSession, runningChildSession } from "../../src/chat/child-session";

const call = (state: Partial<Pick<Extract<ToolState, { status: "running" }>, "input" | "metadata">> = {}, id = "call"): ToolPart => ({
  id, type: "tool", sessionID: "ses_parent", messageID: "msg", tool: "subagent", callID: id,
  state: { status: "running", input: { agent: "general", description: "Review the parser" }, time: { start: 100 }, ...state },
});
const session = (id: string, extra: Partial<Session> = {}): Session => ({
  id, title: id, parentID: "ses_parent", projectID: "p", directory: "/repo", time: { created: 200, updated: 200 }, ...extra,
});

test("a subagent call names its session in what it reported, then in what it was given", () => {
  expect(linkedChildSession(call({ metadata: { sessionID: "ses_reported" } }))).toBe("ses_reported");
  expect(linkedChildSession(call({ metadata: { sessionId: " ses_old " } }))).toBe("ses_old");
  expect(linkedChildSession(call({ input: { sessionID: "ses_given" } }))).toBe("ses_given");
  expect(linkedChildSession(call({ metadata: { sessionID: " " } }))).toBeUndefined();
});

test("a running call without a session takes the one child that can be its own", () => {
  const find = (sessions: Session[], siblings: ToolPart[] = []) => runningChildSession(call(), siblings, sessions);
  expect(find([session("ses_a")])).toBe("ses_a");
  expect(find([session("ses_a", { time: { created: 50, updated: 50 } })])).toBeUndefined();
  expect(find([session("ses_a", { agent: "explore" })])).toBeUndefined();
  expect(find([session("ses_a"), session("ses_b")])).toBeUndefined();
  expect(find([session("ses_a"), session("ses_b", { title: "Review the parser" })])).toBe("ses_b");
  expect(find([session("ses_a"), session("ses_b")], [call({ metadata: { sessionID: "ses_a" } }, "other")])).toBe("ses_b");
});
