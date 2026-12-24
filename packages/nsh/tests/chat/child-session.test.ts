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

test("a finished call can name its session only in its output", () => {
  const find = (output: string, state = {}) => linkedChildSession(call(state), () => output);
  expect(find('Done.\n<task_metadata>{"sessionId":"ses_meta"}</task_metadata>')).toBe("ses_meta");
  expect(find("<task_metadata>broken</task_metadata>\ntask_id: ses_task")).toBe("ses_task");
  expect(find("session_id: ses_a\ntask_id: ses_b")).toBe("ses_b");
  expect(find("Session ID: ses_line")).toBe("ses_line");
  expect(find('<task id="ses_tag" state="completed">Done</task>')).toBe("ses_tag");
  expect(find("Done.")).toBeUndefined();
  expect(find("task_id: ses_out", { metadata: { sessionID: "ses_reported" } })).toBe("ses_reported");
  expect(find("task_id: ses_out", { input: { sessionID: "ses_given" } })).toBe("ses_out");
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
