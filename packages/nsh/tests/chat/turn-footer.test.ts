import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { summarizeChanges } from "../../src/chat/activity-summary";
import { splitTurns, turnRows } from "../../src/chat/rows";
import type { Row } from "../../src/chat/rows";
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
