import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { readSubagentRun, type SubagentRun } from "@/lib/opencode/subagent-run";

import { summarizeChanges } from "../../src/chat/activity-summary";
import { splitTurns, toolPart, turnRows } from "../../src/chat/rows";
import type { Around, Row } from "../../src/chat/rows";
import { footerMovesOn, keepShownReports, subagentReports, timelineMessage } from "../../src/chat/turns";
import { formatTurnDuration } from "../../src/lib/timeFormat";
import { turnFooterModel } from "../../src/lib/turn-footer-model";

const text = (messageId: string): PartShell => ({
  id: `${messageId}:text`, messageId, kind: "text", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
});

const prompt = (id: string, created: number): MessageShell => ({ id, role: "user", created, parts: [text(id)] });

const reply = (id: string, fields: Partial<MessageShell>): MessageShell => ({
  id, role: "assistant", created: 1_000, completed: 2_000, finish: "stop", agent: "build",
  providerId: "anthropic", modelId: "claude-sonnet-5-5", parts: [text(id)], ...fields,
});

const footer = (messages: MessageShell[]) => {
  const rows = splitTurns(messages).flatMap((turn) => turnRows(turn, { open: new Set() }, false));
  return rows.find((row): row is Extract<Row, { kind: "footer" }> => row.kind === "footer");
};

const catalog = [{
  id: "anthropic",
  models: [
    { id: "claude-sonnet-5-5", modelID: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", variants: { high: {}, max: {} } },
    { id: "claude-haiku-5-5", modelID: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  ],
}];

test("the turn's duration reads in seconds under a minute and in minutes from one, as React's footer does", () => {
  expect(formatTurnDuration(42_000)).toBe("42.0s");
  expect(formatTurnDuration(121_900)).toBe("2m 2s");
  expect(formatTurnDuration(59_999)).toBe("60.0s");
  expect(formatTurnDuration(3_600_000)).toBe("1h");
  expect(formatTurnDuration(3_725_000)).toBe("1h 2m");
});

test("the footer row runs from the prompt to the stopped reply's end and carries the model's provider and variant", () => {
  const row = footer([prompt("u1", 10_000), reply("a1", { created: 10_500, completed: 131_900, variant: "high" })]);
  expect(row).toMatchObject({ providerId: "anthropic", modelId: "claude-sonnet-5-5", variant: "high", agent: "build", durationMs: 121_900, timestamp: 131_900 });
});

test("a reply without its own variant takes the turn's first one", () => {
  const row = footer([prompt("u1", 0), reply("a1", { finish: "tool-calls", variant: "max" }), reply("a2", { completed: 3_000 })]);
  expect(row?.variant).toBe("max");
});

test("a turn that ended in an error shows no duration", () => {
  expect(footer([prompt("u1", 0), reply("a1", { completed: undefined, finish: "error", error: JSON.stringify({ type: "UnknownError", message: "boom" }) })]))
    .toMatchObject({ durationMs: null, timestamp: 1_000 });
});

test("a reply with no prompt before it belongs to no turn and has no footer, as in React", () => {
  expect(footer([reply("a1", {})])).toBeUndefined();
});

test("a failed reply without text shows its error and the provider response", () => {
  const error = JSON.stringify({
    type: "APIError", message: "Fixture credentials were rejected.", response: { body: ' {"error":"fixture"} ' },
  });
  const failed = reply("a1", { finish: "error", parts: [], error });
  expect(footer([prompt("u1", 0), failed])?.error).toEqual({
    text: "Opencode failed to send message with error: Fixture credentials were rejected.",
    responseBody: '{"error":"fixture"}',
  });
  expect(footer([prompt("u1", 0), failed, reply("a2", {})])?.error).toBeNull();
});

test("the footer names the model as the catalog does, and a model with variants that ran without one reads Default", () => {
  expect(turnFooterModel(catalog, "anthropic", "claude-sonnet-5-5", "high")).toEqual({ name: "Claude Sonnet 5.5", variant: "high" });
  expect(turnFooterModel(catalog, "anthropic", "claude-sonnet-5-5", null)).toEqual({ name: "Claude Sonnet 5.5", variant: "Default" });
  expect(turnFooterModel(catalog, "anthropic", "claude-haiku-5-5", "high")).toEqual({ name: "Claude Haiku 5.5", variant: undefined });
  expect(turnFooterModel(catalog, "other", "my-custom-model", null).variant).toBeUndefined();
});

test("a changed file counts its edits across the turn, and shows no counts when one edit does not say", () => {
  const edit = (id: string): PartShell => ({ ...text("a1"), id, kind: "tool", tool: "edit", status: "completed" });
  const files = new Map(Object.entries({
    one: [{ file: "src/a.ts", additions: 2, deletions: 1 }],
    two: [{ file: "src/a.ts", additions: 3, deletions: 0 }, { file: "src/b.ts" }],
  }));
  const states = (id: string) => JSON.stringify({ metadata: { files: files.get(id) } });
  expect(summarizeChanges([edit("one"), edit("two")], states).files).toEqual([
    { file: "src/a.ts", additions: 5, deletions: 1 }, { file: "src/b.ts" },
  ]);
});

const task: PartShell = { ...text("a1"), id: "task", kind: "tool", tool: "subagent", status: "completed", started: 1_000, ended: 1_010 };
const taskStates = (id: string) => (id === "task" ? JSON.stringify({ metadata: { status: "running", sessionID: "child" } }) : null);
const report = (created: number): MessageShell => ({
  id: "report", role: "notice", created, parts: [],
  notice: JSON.stringify({ role: "synthetic", text: "Found it", time: { created }, description: "Look", metadata: { source: "subagent", childID: "child", state: "completed" } }),
});
const shown = (messages: MessageShell[]) => keepShownReports(messages, (part) => toolPart(part, taskStates), () => undefined);

test("a report that came after the answer is drawn as called, and one the agent still waited for stays in its task row", () => {
  const late = [prompt("u1", 0), reply("a1", { parts: [task, text("a1")] }), report(4_000)];
  expect(shown(late)).toEqual(late);
  expect(readSubagentRun(timelineMessage(late[2]))?.called).toBe(true);
  const waited = [prompt("u1", 0), reply("a1", { finish: "tool-calls", parts: [task] }), report(4_000)];
  expect(shown(waited).map(({ id }) => id)).toEqual(["u1", "a1"]);
});

test("a background subagent's row takes its time, state and text from its report", () => {
  const messages = [prompt("u1", 0), reply("a1", { parts: [task, text("a1")] }), report(4_000)];
  const row = (around: Around) => turnRows(splitTurns(messages)[0], { open: new Set() }, false, taskStates, false, undefined, false, around)
    .find((row): row is Extract<Row, { kind: "tool" }> => row.kind === "tool");
  const runs = subagentReports(messages);
  const run = runs.get("child");
  if (!run) throw new Error("no report");
  const as = (state: SubagentRun["state"]) => row({ runs: new Map([["child", { ...run, state }]]) });
  expect(row({ runs })).toMatchObject({ duration: "3.0s", status: "completed", subagent: { text: "Found it" } });
  expect(as("error")).toMatchObject({ duration: "3.0s", status: "error", subagent: { text: "Found it" } });
  expect(as("cancelled")).toMatchObject({ status: "completed", subagent: { label: "stopped" } });
  const saved: MessageShell = { ...report(0), notice: JSON.stringify({ role: "synthetic", text: "", metadata: { source: "subagent", childID: "child", state: "completed" } }) };
  expect(row({ runs: subagentReports([saved]) })).toMatchObject({ duration: null, status: "completed", subagent: { textUnknown: true } });
  expect(row({ active: new Set(["child"]) })).toMatchObject({ status: "running", subagent: { label: "background" } });
  expect(row({})).toMatchObject({ duration: null, status: "completed", subagent: { text: "" } });
});

test("the footer moves on to the answer after a report when the same agent and model gave both", () => {
  const turnsWith = (second: Partial<MessageShell>) => splitTurns([prompt("u1", 0), reply("a1", {}), report(4_000), reply("a2", { created: 4_100, completed: 5_000, ...second })]);
  const same = turnsWith({});
  expect(footerMovesOn(same[0], same[1], false)).toBe(true);
  const other = turnsWith({ modelId: "claude-haiku-5-5" });
  expect(footerMovesOn(other[0], other[1], false)).toBe(false);
  const asked = splitTurns([prompt("u1", 0), reply("a1", {}), prompt("u2", 4_000), reply("a2", {})]);
  expect(footerMovesOn(asked[0], asked[1], false)).toBe(false);
  expect(turnRows(same[1], { open: new Set() }, false).find((row) => row.kind === "footer")).toMatchObject({ durationMs: 1_000 });
});

test("a turn that waits for a retry says why, and loses the notice when the next attempt starts", () => {
  const retry = JSON.stringify({ attempt: 2, at: 9_000, error: { type: "provider", message: "Rate limit reached" } });
  const running = (fields: Partial<MessageShell>) => turnRows(
    splitTurns([prompt("u1", 0), reply("a1", { completed: undefined, finish: undefined, parts: [], ...fields })])[0], { open: new Set() }, true,
  ).find((row) => row.kind === "footer");
  expect(running({ retry })).toMatchObject({ durationMs: null, error: { text: "Opencode failed to send a message. Retry attempt info: Rate limit reached" } });
  expect(running({})).toBeUndefined();
});
